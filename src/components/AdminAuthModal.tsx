import React, { useState } from 'react';
import { AdminAuth } from '../utils/adminAuth';
import { Lock, KeyRound, AlertCircle, X, CheckCircle2 } from 'lucide-react';

interface AdminAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  actionTitle?: string;
  actionDescription?: string;
}

export const AdminAuthModal: React.FC<AdminAuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  actionTitle = 'Admin Authorization Required',
  actionDescription = 'Enter the administrative password to modify, delete, or save changes to airport settings and mappings.',
}) => {
  const [password, setPassword] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const result = AdminAuth.verifyAndLogin(password);
    if (result.success) {
      setPassword('');
      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } else {
      setError(result.error || 'Incorrect password.');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--theme-border)] bg-[var(--theme-card)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text)] tracking-tight font-sans">
                {actionTitle}
              </h3>
              <div className="text-[11px] text-[var(--theme-text-secondary)] font-mono">
                Security Verification
              </div>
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
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs text-[var(--theme-text-secondary)] leading-relaxed">
            {actionDescription}
          </p>

          <div>
            <label className="block text-[11px] font-mono font-semibold uppercase text-[var(--theme-text-secondary)] mb-1.5">
              Enter Admin Password
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[var(--theme-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                autoFocus
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder="Enter password"
                className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-lg pl-9 pr-4 py-2.5 text-sm text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-mono tracking-widest"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg flex items-center gap-2 text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold text-[var(--theme-on-warning)] bg-amber-500 hover:bg-amber-400 rounded-lg transition-colors flex items-center gap-1.5 shadow-sm shadow-amber-500/20"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Authorize Access
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
