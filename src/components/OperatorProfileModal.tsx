import React, { useEffect, useState } from 'react';
import { ChatUser } from '../types/chat';
import { getOperationalShift } from '../utils/shiftDirectory';
import { OutlookProfile, OutlookService, OutlookStatus } from '../services/outlookService';
import { useDXBTheme } from '../utils/themeSystem';
import {
  X,
  User,
  Shield,
  MapPin,
  Mail,
  Briefcase,
  Building2,
  Phone,
  Smartphone,
  ExternalLink,
  RefreshCw,
  LogOut,
  AlertCircle,
  CheckCircle2,
  Radio,
  Lock,
} from 'lucide-react';

interface OperatorProfileModalProps {
  user: ChatUser | null;
  currentUser: ChatUser | null;
  onClose: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  online: 'Active On Duty',
  at_gate: 'At Stand / Gate',
  busy: 'Busy / High Load',
  away: 'Away / On Break',
};

export const OperatorProfileModal: React.FC<OperatorProfileModalProps> = ({
  user,
  currentUser,
  onClose,
}) => {
  useDXBTheme();
  const [status, setStatus] = useState<OutlookStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [directoryMatches, setDirectoryMatches] = useState<OutlookProfile[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<OutlookProfile | null>(null);
  const [searchText, setSearchText] = useState('');
  const [photoFailed, setPhotoFailed] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const isSelf = Boolean(user && currentUser && user.id === currentUser.id);
  const shift = getOperationalShift(user?.shift);

  useEffect(() => {
    if (!user) return;
    setSearchText(user.name || '');
    setSelectedMatch(null);
    setDirectoryMatches([]);
    setDirectoryError(null);
    setPhotoFailed(false);
  }, [user?.id]);

  const loadStatus = async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const next = await OutlookService.getStatus();
      setStatus(next);
    } catch (err: any) {
      setStatusError(err?.message || 'Could not read Microsoft Outlook status.');
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    void loadStatus();
  }, [user?.id]);

  // Load Outlook profile for the selected operator when a session is active.
  useEffect(() => {
    if (!user || !status?.connected) return;
    let cancelled = false;
    const run = async () => {
      setDirectoryLoading(true);
      setDirectoryError(null);
      try {
        if (isSelf) {
          const me = await OutlookService.getMe();
          if (!cancelled) {
            setSelectedMatch(me);
            setDirectoryMatches([me]);
          }
        } else {
          const query = String(user.name || '').split('/')[0].trim();
          if (!query) {
            if (!cancelled) setDirectoryMatches([]);
            return;
          }
          let matches = await OutlookService.searchUsers(query, 8);
          if (matches.length === 0 && query.includes(' ')) {
            matches = await OutlookService.searchUsers(query.split(/\s+/)[0], 8);
          }
          if (cancelled) return;
          setDirectoryMatches(matches);
          if (matches.length > 0) {
            const exact = matches.find(
              (m) =>
                (m.displayName || '').toLowerCase() === (user.name || '').trim().toLowerCase() ||
                (m.email || '').toLowerCase() === (user.name || '').trim().toLowerCase()
            );
            setSelectedMatch(exact || matches[0]);
          } else {
            setSelectedMatch(null);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setDirectoryError(err?.message || 'Could not load the Outlook directory profile.');
        }
      } finally {
        if (!cancelled) setDirectoryLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [user?.id, status?.connected, isSelf]);

  if (!user) return null;

  const runDirectorySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchText.trim() || !status?.connected) return;
    setDirectoryLoading(true);
    setDirectoryError(null);
    try {
      const matches = await OutlookService.searchUsers(searchText.trim(), 8);
      setDirectoryMatches(matches);
      setSelectedMatch(matches[0] || null);
      setPhotoFailed(false);
    } catch (err: any) {
      setDirectoryError(err?.message || 'Directory search failed.');
    } finally {
      setDirectoryLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await OutlookService.disconnect();
      setSelectedMatch(null);
      setDirectoryMatches([]);
      await loadStatus();
    } catch (err: any) {
      setStatusError(err?.message || 'Could not disconnect Microsoft Outlook.');
    } finally {
      setDisconnecting(false);
    }
  };

  const displayRole = user.role || 'Operations Specialist';

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-card)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/40 flex items-center justify-center text-sky-400 shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[var(--theme-text)] font-sans truncate">
                Operator Profile
              </h2>
              <p className="text-[11px] text-[var(--theme-text-secondary)] font-mono truncate">
                {isSelf ? 'Your chat identity and Microsoft 365 details' : 'Chat identity and Microsoft 365 directory details'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors shrink-0"
            title="Close profile"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {/* Chat identity card */}
          <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)]/60 p-4">
            <div className="flex items-start gap-3">
              <div
                className="w-12 h-12 rounded-full flex items-center justify-center text-base font-black text-[var(--theme-on-warning)] shrink-0 shadow font-mono"
                style={{ backgroundColor: user.color || '#10b981' }}
              >
                {user.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-bold text-[var(--theme-text)] font-sans truncate">
                    {user.name}
                  </h3>
                  {shift && (
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold ${shift.badgeClass}`}>
                      {shift.id}
                    </span>
                  )}
                  {isSelf && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--theme-accent)]/20 text-[var(--theme-accent)] text-[9px] font-mono font-bold border border-[var(--theme-accent)]/40">
                      YOU
                    </span>
                  )}
                </div>
                <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono text-[var(--theme-text-secondary)]">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">{displayRole}</span>
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{user.station || 'DXB Central Command'}</span>
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Radio className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">{STATUS_LABELS[user.status] || 'Active'}</span>
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0" />
                    <span className="truncate">AOCC Live Chat</span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Microsoft Outlook / Graph section */}
          <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)]/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-bold text-sky-400 uppercase font-mono tracking-wider flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                Microsoft Outlook / Microsoft 365 Profile
              </h3>
              {status?.configured && status?.connected && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={disconnecting}
                  className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[10px] font-mono font-bold flex items-center gap-1 disabled:opacity-50"
                >
                  <LogOut className="w-3 h-3" />
                  {disconnecting ? 'Disconnecting...' : 'Disconnect'}
                </button>
              )}
            </div>

            {statusLoading && (
              <div className="text-[11px] font-mono text-[var(--theme-text-secondary)]">Checking Microsoft Outlook connection...</div>
            )}

            {statusError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-[11px] font-mono text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{statusError}</span>
              </div>
            )}

            {!statusLoading && status && !status.configured && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <div className="flex items-start gap-2 text-[11px] font-mono text-amber-200">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Microsoft Outlook is not configured on this server yet. Add these variables to the server <code>.env</code> file, then restart:
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1 text-[11px] font-mono text-amber-100/90 bg-[var(--theme-bg)]/70 rounded-lg p-2.5 border border-amber-500/20">
                  {(status.missingEnv.length > 0 ? status.missingEnv : ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET']).map((name) => (
                    <span key={name}>• {name}</span>
                  ))}
                </div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] font-sans">
                  See OUTLOOK_SETUP.md in the project folder for the Microsoft Entra app registration steps.
                </p>
              </div>
            )}

            {!statusLoading && status && status.configured && !status.connected && (
              <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg)]/60 p-3 space-y-2.5">
                <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans">
                  Sign in with your Microsoft 365 work account to see job title, department, office, phone and email for operators in the directory.
                </p>
                <a
                  href={OutlookService.loginUrl(isSelf ? '/' : '/')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-mono text-xs font-bold transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Connect Microsoft Outlook</span>
                </a>
              </div>
            )}

            {status?.connected && (
              <div className="space-y-3">
                {!isSelf && (
                  <form onSubmit={runDirectorySearch} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Search Microsoft 365 directory by name or email..."
                      className="flex-1 bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-sky-400 font-sans min-w-0"
                    />
                    <button
                      type="submit"
                      disabled={directoryLoading || !searchText.trim()}
                      className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-mono text-xs font-bold disabled:opacity-40 flex items-center gap-1 shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${directoryLoading ? 'animate-spin' : ''}`} />
                      <span>Search</span>
                    </button>
                  </form>
                )}

                {directoryError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] font-mono text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{directoryError}</span>
                  </div>
                )}

                {directoryLoading && !selectedMatch && (
                  <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] py-2">
                    Loading Microsoft 365 profile...
                  </div>
                )}

                {!directoryLoading && !selectedMatch && !directoryError && (
                  <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg)]/50 p-3 text-[11px] font-mono text-[var(--theme-text-secondary)]">
                    No matching Microsoft 365 directory profile found for "{searchText || user.name}".
                  </div>
                )}

                {directoryMatches.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase">Matches:</span>
                    {directoryMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedMatch(m);
                          setPhotoFailed(false);
                        }}
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold transition-colors ${
                          selectedMatch?.id === m.id
                            ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                            : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                        }`}
                      >
                        {m.displayName || m.email}
                      </button>
                    ))}
                  </div>
                )}

                {selectedMatch && (
                  <div className="rounded-xl border border-sky-500/30 bg-[var(--theme-bg)]/70 p-3.5">
                    <div className="flex items-start gap-3">
                      {photoFailed ? (
                        <div className="w-14 h-14 rounded-full flex items-center justify-center text-lg font-black text-[var(--theme-on-warning)] bg-sky-500 shrink-0">
                          {(selectedMatch.displayName || selectedMatch.email || 'O').charAt(0).toUpperCase()}
                        </div>
                      ) : (
                        <img
                          src={OutlookService.photoUrl(selectedMatch.id)}
                          alt={selectedMatch.displayName || 'Outlook profile'}
                          onError={() => setPhotoFailed(true)}
                          className="w-14 h-14 rounded-full object-cover border border-[var(--theme-border)] shrink-0 bg-[var(--theme-card-secondary)]"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-bold text-[var(--theme-text)] font-sans truncate">
                          {selectedMatch.displayName || 'Microsoft 365 User'}
                        </div>
                        {selectedMatch.jobTitle && (
                          <div className="text-[11px] font-mono text-sky-300 flex items-center gap-1.5">
                            <Briefcase className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{selectedMatch.jobTitle}</span>
                          </div>
                        )}
                        {selectedMatch.department && (
                          <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{selectedMatch.department}</span>
                          </div>
                        )}
                        {selectedMatch.officeLocation && (
                          <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{selectedMatch.officeLocation}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 pt-3 border-t border-[var(--theme-border)] grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono">
                      {selectedMatch.email && (
                        <a
                          href={`mailto:${selectedMatch.email}`}
                          className="flex items-center gap-1.5 min-w-0 text-[var(--theme-text)] hover:text-sky-300"
                          title={`Email ${selectedMatch.email}`}
                        >
                          <Mail className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="truncate">{selectedMatch.email}</span>
                        </a>
                      )}
                      {selectedMatch.userPrincipalName && selectedMatch.userPrincipalName !== selectedMatch.email && (
                        <div className="flex items-center gap-1.5 min-w-0 text-[var(--theme-text-secondary)]">
                          <User className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{selectedMatch.userPrincipalName}</span>
                        </div>
                      )}
                      {selectedMatch.mobilePhone && (
                        <a
                          href={`tel:${selectedMatch.mobilePhone}`}
                          className="flex items-center gap-1.5 min-w-0 text-[var(--theme-text)] hover:text-emerald-300"
                        >
                          <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="truncate">{selectedMatch.mobilePhone}</span>
                        </a>
                      )}
                      {selectedMatch.businessPhones?.[0] && (
                        <a
                          href={`tel:${selectedMatch.businessPhones[0]}`}
                          className="flex items-center gap-1.5 min-w-0 text-[var(--theme-text)] hover:text-emerald-300"
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="truncate">{selectedMatch.businessPhones[0]}</span>
                        </a>
                      )}
                      {selectedMatch.employeeId && (
                        <div className="flex items-center gap-1.5 min-w-0 text-[var(--theme-text-secondary)]">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Employee ID: {selectedMatch.employeeId}</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex items-center gap-2 flex-wrap">
                      <a
                        href={OutlookService.outlookWebUrl(selectedMatch.email)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 font-mono text-[11px] font-bold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open in Outlook</span>
                      </a>
                      {selectedMatch.email && (
                        <a
                          href={`mailto:${selectedMatch.email}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] font-mono text-[11px] font-bold"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Send email</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[var(--theme-border)] bg-[var(--theme-bg)] flex items-center justify-between gap-2">
          <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono truncate">
            Profile data comes from your Microsoft 365 tenant directory
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
