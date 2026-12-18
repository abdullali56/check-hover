import React, { useState, useEffect } from 'react';
import { ChatMessage, ChatUser, UserStatus } from '../types/chat';
import { useAvailableDirectories } from '../utils/rolesAndStations';
import { useDXBTheme } from '../utils/themeSystem';
import { DEFAULT_OPERATIONAL_SHIFT, OPERATIONAL_SHIFTS, normalizeOperationalShift } from '../utils/shiftDirectory';
import {
  X,
  User,
  Shield,
  MapPin,
  Palette,
  Download,
  Bell,
  MessageSquare,
  Sparkles,
  Check,
  Send,
  LogOut,
  Plus,
} from 'lucide-react';

interface ChatOptionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: ChatUser | null;
  onUpdateProfile: (updates: Partial<ChatUser>) => void;
  onSelectQuickTemplate: (text: string, isUrgent?: boolean) => void;
  onLogout?: () => void;
  messages: ChatMessage[];
  currentChannelName: string;
}

const COLOR_OPTIONS = [
  '#10b981', '#38bdf8', '#f59e0b', '#ec4899', '#8b5cf6',
  '#06b6d4', '#f97316', '#84cc16', '#a855f7', '#14b8a6',
];

const QUICK_TEMPLATES = [
  {
    label: '🚨 Stand Reassignment Alert',
    text: 'Requesting stand reassignment for inbound widebody due to gate delay on previous flight.',
    urgent: true,
  },
  {
    label: '⏱ Gate Closure / Final Call',
    text: 'Gate closing in 5 minutes. Final Call passenger boarding active.',
    urgent: true,
  },
  {
    label: '🛬 Aircraft On Block',
    text: 'Flight confirmed on block. Chocks inserted, requesting ground tug & GPU connection.',
    urgent: false,
  },
  {
    label: '⚡ Baggage Belt Congestion',
    text: 'Baggage belt congestion reported. Expediting offload for transfer luggage.',
    urgent: false,
  },
  {
    label: '✈️ Pushback Clearance Ready',
    text: 'Towbar connected and passenger doors armed. Ready for pushback clearance.',
    urgent: false,
  },
  {
    label: '⚠️ Remote Stand Bussing Required',
    text: 'Remote stand assigned. Passenger shuttle bus dispatch required immediately.',
    urgent: true,
  },
];

export const ChatOptionsModal: React.FC<ChatOptionsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUpdateProfile,
  onSelectQuickTemplate,
  onLogout,
  messages,
  currentChannelName,
}) => {
  const { roles: availableRoles, stations: availableStations } = useAvailableDirectories();
  useDXBTheme();

  const [name, setName] = useState(currentUser?.name || '');
  const [role, setRole] = useState(currentUser?.role || availableRoles[0] || 'SUPERVISOR');
  const [isCustomRole, setIsCustomRole] = useState(false);
  const [customRoleText, setCustomRoleText] = useState('');

  const [station, setStation] = useState(currentUser?.station || availableStations[0] || 'Terminal 3 Concourse A');
  const [isCustomStation, setIsCustomStation] = useState(false);
  const [customStationText, setCustomStationText] = useState('');

  const [color, setColor] = useState(currentUser?.color || '#10b981');
  const [status, setStatus] = useState<UserStatus>(currentUser?.status || 'online');
  const [shift, setShift] = useState<string>(normalizeOperationalShift(currentUser?.shift) || DEFAULT_OPERATIONAL_SHIFT);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (currentUser) {
      setName(currentUser.name || '');
      setRole(currentUser.role || availableRoles[0] || 'SUPERVISOR');
      setStation(currentUser.station || availableStations[0] || 'Terminal 3 Concourse A');
      setColor(currentUser.color || '#10b981');
      setStatus(currentUser.status || 'online');
      setShift(normalizeOperationalShift(currentUser.shift) || DEFAULT_OPERATIONAL_SHIFT);
    }
  }, [
    isOpen,
    currentUser?.name,
    currentUser?.role,
    currentUser?.station,
    currentUser?.color,
    currentUser?.status,
    currentUser?.shift,
    availableRoles[0],
    availableStations[0],
  ]);

  if (!isOpen) return null;

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const finalRole = isCustomRole ? customRoleText.trim() || role : role;
    const finalStation = isCustomStation ? customStationText.trim() || station : station;

    onUpdateProfile({
      name: name.trim(),
      role: finalRole,
      station: finalStation,
      color,
      status,
      shift: normalizeOperationalShift(shift) || DEFAULT_OPERATIONAL_SHIFT,
    });
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2000);
  };

  const handleExportHandover = () => {
    const header = `====================================================\nDXB AOCC OPERATIONAL CHAT & HANDOVER LOG\nExported: ${new Date().toISOString()} (GST: ${new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' })})\nChannel: #${currentChannelName}\n====================================================\n\n`;
    
    const body = messages
      .map((m) => {
        const timeStr = new Date(m.timestamp).toLocaleTimeString('en-GB', {
          timeZone: 'Asia/Dubai',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        const urgentTag = m.urgent ? ' [URGENT]' : '';
        const tags = [
          m.flightTag ? `Flight: ${m.flightTag}` : '',
          m.standTag ? `Stand: ${m.standTag}` : '',
          m.gateTag ? `Gate: ${m.gateTag}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        const metaTag = tags ? ` (${tags})` : '';

        return `[${timeStr} GST] [${m.userStation}] ${m.userName} (${m.userRole})${urgentTag}:\n${m.text}${metaTag}\n`;
      })
      .join('\n');

    const blob = new Blob([header + body], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `DXB-AOCC-Handover-Log-${Date.now()}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[var(--theme-border)] bg-[var(--theme-card)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--theme-text)] font-sans">Chat Options & Profile</h2>
              <p className="text-xs text-[var(--theme-text-secondary)] font-mono">Controller Identity, Quick Broadcasts & Handover Logs</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-6 flex-1 divide-y divide-[var(--theme-border)]">
          {/* 1. Controller Profile Form */}
          <div>
            <h3 className="text-xs font-bold text-amber-400 uppercase font-mono tracking-wider mb-3 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5" />
              Operator Callsign & Duty Station
            </h3>

            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Operator Name / Mobile or EXT. */}
                <div>
                  <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] mb-1">
                    Operator Name / Mobile or EXT.
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="e.g. Abdullah Ali / Number"
                    className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* Duty Status */}
                <div>
                  <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] mb-1">
                    Duty Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as UserStatus)}
                    className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                  >
                    <option value="online">🟢 Active On Duty</option>
                    <option value="at_gate">🟠 At Stand / Gate</option>
                    <option value="busy">🔴 Busy / High Load</option>
                    <option value="away">⚪ Away / On Break</option>
                  </select>
                </div>

                {/* Operational Role */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-mono text-[var(--theme-text-secondary)]">
                      Operational Role
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomRole(!isCustomRole)}
                      className="text-[10px] text-amber-400 hover:text-amber-300 font-mono underline"
                    >
                      {isCustomRole ? 'Preset' : '+ Custom'}
                    </button>
                  </div>
                  {isCustomRole ? (
                    <input
                      type="text"
                      value={customRoleText}
                      onChange={(e) => setCustomRoleText(e.target.value)}
                      placeholder="e.g. De-icing Coordinator"
                      className="w-full bg-[var(--theme-bg)] border border-amber-500/60 rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none"
                    />
                  ) : (
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                    >
                      {availableRoles.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Duty Station / Terminal */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-mono text-[var(--theme-text-secondary)]">
                      Duty Station / Location
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomStation(!isCustomStation)}
                      className="text-[10px] text-amber-400 hover:text-amber-300 font-mono underline"
                    >
                      {isCustomStation ? 'Preset' : '+ Custom'}
                    </button>
                  </div>
                  {isCustomStation ? (
                    <input
                      type="text"
                      value={customStationText}
                      onChange={(e) => setCustomStationText(e.target.value)}
                      placeholder="e.g. Apron Stand 502 Field Unit"
                      className="w-full bg-[var(--theme-bg)] border border-amber-500/60 rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none"
                    />
                  ) : (
                    <select
                      value={station}
                      onChange={(e) => setStation(e.target.value)}
                      className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                    >
                      {availableStations.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Shift Team */}
              <div>
                <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] mb-1.5">
                  Shift Team
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {OPERATIONAL_SHIFTS.map((sh) => {
                    const isSelected = shift === sh.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => setShift(sh.id)}
                        className={`py-1.5 rounded-lg border text-[11px] font-mono font-bold transition-all ${
                          isSelected
                            ? `${sh.badgeClass} shadow-sm`
                            : 'bg-[var(--theme-bg)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                        }`}
                      >
                        {sh.id}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Avatar Color Picker */}
              <div>
                <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] mb-1.5">
                  Avatar Color Accent
                </label>
                <div className="flex items-center gap-2">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        color === c ? 'scale-125 ring-2 ring-[var(--theme-text)] ring-offset-2 ring-offset-[var(--theme-modal)]' : 'hover:scale-110'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              {/* Save Button */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-bold text-xs transition-colors flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save Identity
                </button>
                {savedSuccess && (
                  <span className="text-xs text-emerald-400 font-mono font-bold animate-pulse">
                    ✓ Identity updated & synced across network
                  </span>
                )}
              </div>
            </form>
          </div>

          {/* 2. Quick Operational Broadcast Templates */}
          <div className="pt-5">
            <h3 className="text-xs font-bold text-amber-400 uppercase font-mono tracking-wider mb-2 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Quick Operational Broadcast Templates
            </h3>
            <p className="text-[11px] text-[var(--theme-text-secondary)] mb-3">
              Click any template to insert directly into your current chat channel:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {QUICK_TEMPLATES.map((tmpl, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    onSelectQuickTemplate(tmpl.text, tmpl.urgent);
                    onClose();
                  }}
                  className={`p-2.5 rounded-lg border text-left transition-all group flex flex-col justify-between gap-1.5 ${
                    tmpl.urgent
                      ? 'bg-rose-500/10 border-rose-500/30 hover:bg-rose-500/20 hover:border-rose-500/60'
                      : 'bg-[var(--theme-bg)] border-[var(--theme-border)] hover:bg-[var(--theme-card-secondary)]/80 hover:border-[var(--theme-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-bold text-[var(--theme-text)] group-hover:text-amber-300">
                      {tmpl.label}
                    </span>
                    <Send className="w-3 h-3 text-[var(--theme-text-secondary)] group-hover:text-amber-400 transition-colors" />
                  </div>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] line-clamp-2">{tmpl.text}</p>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Shift Handover Export */}
          <div className="pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                Shift Handover Export
              </h3>
              <p className="text-[11px] text-[var(--theme-text-secondary)]">
                Download formatted timestamped chat transcript for shift handover records.
              </p>
            </div>
            <button
              onClick={handleExportHandover}
              className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] font-mono text-xs border border-[var(--theme-border)] transition-colors flex items-center gap-1.5 shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              Export Handover Log (.txt)
            </button>
          </div>

          {/* 4. Log Out / Session Sign-Out */}
          {onLogout && (
            <div className="pt-5 border-t border-[var(--theme-border)]/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-rose-500 uppercase font-mono tracking-wider flex items-center gap-1.5">
                  <LogOut className="w-3.5 h-3.5 text-rose-500" />
                  Sign Out from AOCC Chat
                </h3>
                <p className="text-[11px] text-[var(--theme-text-secondary)]">
                  Disconnect your callsign from live chat and return to operator sign-in.
                </p>
              </div>
              <button
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="px-3.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 hover:text-rose-400 font-bold text-xs border border-rose-500/40 transition-colors flex items-center gap-1.5 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out from Chat</span>
              </button>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-[var(--theme-border)] bg-[var(--theme-bg)] flex items-center justify-between">
          <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
            DXB AOCC Communications Protocol v2.5
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
