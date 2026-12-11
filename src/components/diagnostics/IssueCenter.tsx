import React from 'react';
import { useIssueStore, Issue } from '../../utils/issueStore';
import { AlertTriangle, ShieldAlert, FileText, Trash2, Zap } from 'lucide-react';

export const IssueCenter: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { issues, clearIssues } = useIssueStore();

  const generateReport = () => {
    const report = issues.map((i: Issue) => 
      `[${i.severity}] ${i.category}: ${i.description} (Module: ${i.module}, Component: ${i.component})\nFix: ${i.recommendedFix}\n`
    ).join('\n---\n');
    
    const blob = new Blob([report], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DXB_OPS_Issue_Report_${new Date().toISOString().slice(0,10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-md">
      <div className="w-full max-w-6xl h-[85vh] bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)]">
        <div className="px-6 py-4 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--theme-text)] font-mono flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            DXB OPS Issue Center ({issues.length} active)
          </h2>
          <div className="flex gap-2">
            <button onClick={generateReport} className="flex items-center gap-2 px-3 py-1.5 bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-xs font-bold rounded-lg transition-colors">
              <FileText className="w-3.5 h-3.5" />
              Generate Report
            </button>
            <button onClick={clearIssues} className="flex items-center gap-2 px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-bold rounded-lg transition-colors">
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
            <button onClick={onClose} className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]">✕</button>
          </div>
        </div>

        <div className="flex-1 p-6 overflow-y-auto space-y-4">
          {issues.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-[var(--theme-text-secondary)]">
              <Zap className="w-16 h-16 opacity-20" />
              <p>No active issues detected.</p>
            </div>
          )}
          {issues.map((issue: Issue) => (
            <div key={issue.id} className="p-4 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl flex gap-4">
              <div className={`p-2 rounded-lg shrink-0 ${issue.severity === 'CRITICAL' ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-400'}`}>
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="flex-1 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold font-mono text-[var(--theme-text-secondary)]">{issue.category} · {issue.severity}</span>
                  <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">{issue.timestamp}</span>
                </div>
                <div className="text-sm font-bold text-[var(--theme-text)]">{issue.description}</div>
                <div className="text-xs text-[var(--theme-text-secondary)]">
                  <span className="font-semibold text-[var(--theme-text-secondary)]">Module:</span> {issue.module} / <span className="font-semibold text-[var(--theme-text-secondary)]">Component:</span> {issue.component}
                </div>
                <div className="text-xs text-emerald-400 font-mono mt-2 bg-emerald-500/10 p-2 rounded">
                  <span className="font-bold">Fix:</span> {issue.recommendedFix}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
