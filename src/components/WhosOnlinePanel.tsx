import React from 'react';
import { ChatUser, UserStatus } from '../types/chat';
import { Users, Radio, Shield, MapPin, Circle, AtSign, Lock, MessageSquare, UserCircle2 } from 'lucide-react';
import { useDXBTheme } from '../utils/themeSystem';
import { OPERATIONAL_SHIFTS, getOperationalShift, normalizeOperationalShift } from '../utils/shiftDirectory';

interface WhosOnlinePanelProps {
  users: ChatUser[];
  currentUser: ChatUser | null;
  onMentionUser?: (userName: string) => void;
  onStartPrivateChat?: (user: ChatUser) => void;
  onStatusChange?: (status: UserStatus) => void;
  onShowProfile?: (user: ChatUser) => void;
  className?: string;
}

const PAGE_SIZE = 40;

const STATUS_CONFIG: Record<UserStatus, { label: string; dot: string; bg: string; border: string; colorHex: string; textHex: string }> = {
  online: {
    label: 'Active On Duty',
    dot: 'bg-emerald-400 animate-pulse',
    bg: 'bg-emerald-500/10 text-emerald-300',
    border: 'border-emerald-500/30',
    colorHex: '#10b981',
    textHex: 'text-emerald-400',
  },
  at_gate: {
    label: 'At Stand / Gate',
    dot: 'bg-amber-400',
    bg: 'bg-amber-500/10 text-amber-300',
    border: 'border-amber-500/30',
    colorHex: '#f59e0b',
    textHex: 'text-amber-400',
  },
  busy: {
    label: 'Busy / High Load',
    dot: 'bg-rose-400',
    bg: 'bg-rose-500/10 text-rose-300',
    border: 'border-rose-500/30',
    colorHex: '#f43f5e',
    textHex: 'text-rose-400',
  },
  away: {
    label: 'Away / On Break',
    dot: 'bg-[var(--theme-text-secondary)]',
    bg: 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]',
    border: 'border-[var(--theme-border)]',
    colorHex: '#64748b',
    textHex: 'text-[var(--theme-text-secondary)]',
  },
};

export const WhosOnlinePanel: React.FC<WhosOnlinePanelProps> = ({
  users,
  currentUser,
  onMentionUser,
  onStartPrivateChat,
  onStatusChange,
  onShowProfile,
  className = '',
}) => {
  useDXBTheme();
  const [locationFilter, setLocationFilter] = React.useState<string>('ALL');
  const [searchQuery, setSearchQuery] = React.useState<string>('');
  const [shiftFilter, setShiftFilter] = React.useState<string>('ALL');
  const [visibleCount, setVisibleCount] = React.useState<number>(PAGE_SIZE);

  // Deduplicate users by operator name
  const uniqueUsers = React.useMemo(() => {
    const map = new Map<string, ChatUser>();
    for (const u of users) {
      if (!u || !u.name) continue;
      const key = u.name.trim().toLowerCase();
      const existing = map.get(key);
      if (!existing || u.id === currentUser?.id || (u.lastActive || 0) > (existing.lastActive || 0)) {
        map.set(key, u);
      }
    }
    return Array.from(map.values());
  }, [users, currentUser]);

  // Extract all unique locations
  const availableLocations = React.useMemo(() => {
    const locs = new Set<string>();
    uniqueUsers.forEach((u) => {
      if (u.station) locs.add(u.station);
    });
    return Array.from(locs).sort();
  }, [uniqueUsers]);

  // Sort users: current user first, then active/busy/at_gate, then away
  const sortedUsers = [...uniqueUsers].sort((a, b) => {
    if (a.id === currentUser?.id) return -1;
    if (b.id === currentUser?.id) return 1;
    const statusOrder: Record<UserStatus, number> = { online: 0, at_gate: 1, busy: 2, away: 3 };
    return (statusOrder[a.status] || 0) - (statusOrder[b.status] || 0);
  });

  // Filter users by selected shift, location and search query
  const filteredUsers = sortedUsers.filter((u) => {
    if (shiftFilter !== 'ALL' && normalizeOperationalShift(u.shift) !== shiftFilter) return false;
    if (locationFilter !== 'ALL' && u.station !== locationFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      return (
        u.name.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        u.station.toLowerCase().includes(q) ||
        (u.shift || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  React.useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [shiftFilter, locationFilter, searchQuery]);

  const visibleUsers = filteredUsers.slice(0, visibleCount);
  const shiftCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const u of uniqueUsers) {
      const id = normalizeOperationalShift(u.shift);
      if (id) counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  }, [uniqueUsers]);

  return (
    <div className={`flex flex-col bg-[var(--theme-panel)] border border-[var(--theme-border)] rounded-xl overflow-hidden h-full ${className}`}>
      {/* Current User Quick Status Bar & Location Filter */}
      <div className="p-2 bg-[var(--theme-card-secondary)] border-b border-[var(--theme-border)] space-y-2">
        {currentUser && onStatusChange && (
          <div>
            <div className="text-[10px] text-[var(--theme-text-secondary)] uppercase font-mono font-bold mb-1 flex items-center justify-between">
              <span>Your Duty Status:</span>
              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${STATUS_CONFIG[currentUser.status]?.bg || ''} ${STATUS_CONFIG[currentUser.status]?.border || ''}`}>
                {STATUS_CONFIG[currentUser.status]?.label || 'Active'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {(['online', 'at_gate', 'busy', 'away'] as UserStatus[]).map((st) => {
                const conf = STATUS_CONFIG[st];
                const isSelected = currentUser.status === st;
                return (
                  <button
                    key={st}
                    onClick={() => onStatusChange(st)}
                    className={`px-1.5 py-1 text-[10px] font-semibold rounded border transition-all flex items-center justify-center gap-1 ${
                      isSelected
                        ? `${conf.bg} ${conf.border} font-bold shadow-sm`
                        : 'bg-[var(--theme-bg)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                    }`}
                    title={conf.label}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${conf.dot}`} />
                    <span className="truncate">{st === 'online' ? 'Active' : st === 'at_gate' ? 'At Gate' : st === 'busy' ? 'Busy' : 'Away'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Search Bar */}
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search controller name, role or location..."
            className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2.5 py-1 text-[11px] text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)] focus:outline-none focus:border-[var(--theme-accent)] font-sans"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] text-xs font-mono"
            >
              ×
            </button>
          )}
        </div>

        {/* Shift Team Filter Pills */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none text-[10px] font-mono">
          <button
            type="button"
            onClick={() => setShiftFilter('ALL')}
            className={`px-2 py-0.5 rounded-full shrink-0 border transition-colors ${
              shiftFilter === 'ALL'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-bold'
                : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
            }`}
          >
            All Shifts ({uniqueUsers.length})
          </button>
          {OPERATIONAL_SHIFTS.map((sh) => (
            <button
              key={sh.id}
              type="button"
              onClick={() => setShiftFilter(sh.id)}
              className={`px-2 py-0.5 rounded-full shrink-0 border transition-colors ${
                shiftFilter === sh.id
                  ? `${sh.badgeClass} font-bold`
                  : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
              }`}
              title={`${sh.name} team (${shiftCounts[sh.id] || 0} online)`}
            >
              {sh.id} ({shiftCounts[sh.id] || 0})
            </button>
          ))}
        </div>

        {/* Location / Station Filter Dropdown & Quick Chips */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[var(--theme-accent)] shrink-0" />
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="flex-1 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2 py-1 text-[11px] text-[var(--theme-accent)] font-mono focus:outline-none focus:border-[var(--theme-accent)] truncate"
            >
              <option value="ALL">All Duty Locations ({users.length})</option>
              {availableLocations.map((loc) => {
                const count = users.filter((u) => u.station === loc).length;
                return (
                  <option key={loc} value={loc}>
                    📍 {loc} ({count})
                  </option>
                );
              })}
            </select>
          </div>

          {/* Quick Filter Pills */}
          {availableLocations.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none text-[10px] font-mono">
              <button
                onClick={() => setLocationFilter('ALL')}
                className={`px-2 py-0.5 rounded-full shrink-0 border transition-colors ${
                  locationFilter === 'ALL'
                    ? 'bg-[var(--theme-accent)]/20 text-[var(--theme-accent)] border-[var(--theme-accent)]/50 font-bold'
                    : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                }`}
              >
                All
              </button>
              {availableLocations.slice(0, 6).map((loc) => {
                const count = users.filter((u) => u.station === loc).length;
                const isSel = locationFilter === loc;
                return (
                  <button
                    key={loc}
                    onClick={() => setLocationFilter(loc)}
                    className={`px-2 py-0.5 rounded-full shrink-0 border transition-colors truncate max-w-[120px] ${
                      isSel
                        ? 'bg-[var(--theme-accent)]/20 text-[var(--theme-accent)] border-[var(--theme-accent)]/50 font-bold'
                        : 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                    }`}
                    title={loc}
                  >
                    {loc.replace('Terminal ', 'T').replace('Concourse ', 'C-')} ({count})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Direct Chat Helper Hint */}
      <div className="px-2.5 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-[10px] text-amber-300 font-mono flex items-center justify-between gap-1">
        <span className="flex items-center gap-1.5 truncate">
          <Lock className="w-3 h-3 text-amber-400 shrink-0" />
          <span>Click any operator to chat privately</span>
        </span>
        <span className="text-[9px] text-amber-400/70 font-sans uppercase shrink-0">1-on-1 DM</span>
      </div>

      {/* Users List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5 divide-y divide-[var(--theme-border)]">
        {filteredUsers.length === 0 ? (
          <div className="p-4 text-center text-[var(--theme-text-secondary)] text-xs font-mono">
            No controllers at {locationFilter === 'ALL' ? 'selected filter' : locationFilter}.
          </div>
        ) : (
          visibleUsers.map((user) => {
            const isMe = user.id === currentUser?.id;
            const statusConf = STATUS_CONFIG[user.status] || STATUS_CONFIG.online;
            const shiftInfo = getOperationalShift(user.shift);

            return (
              <div
                key={user.id}
                onClick={() => {
                  if (!isMe && onStartPrivateChat) {
                    onStartPrivateChat(user);
                  }
                }}
                className={`p-2 rounded-lg transition-all flex items-start justify-between gap-2 group ${
                  !isMe && onStartPrivateChat ? 'cursor-pointer hover:bg-[var(--theme-hover)] hover:border-[var(--theme-accent)]/40 hover:ring-1 hover:ring-[var(--theme-accent)]/20' : ''
                } ${
                  isMe ? 'bg-[var(--theme-accent)]/5 border border-[var(--theme-accent)]/20' : 'bg-[var(--theme-bg)]/40 border border-[var(--theme-border)]'
                }`}
                title={!isMe ? `Click to chat privately with ${user.name}` : 'You (Current Operator)'}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  {/* Avatar Circle - Colors dynamically based on duty status */}
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-black text-[var(--theme-on-warning)] shrink-0 relative mt-0.5 shadow font-mono transition-colors duration-200"
                    style={{ backgroundColor: statusConf.colorHex || user.color || '#10b981' }}
                  >
                    {user.name.charAt(0).toUpperCase()}
                    <span
                      className={`w-2 h-2 rounded-full absolute -bottom-0.5 -right-0.5 border border-[var(--theme-bg)] ${statusConf.dot}`}
                    />
                  </div>

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`text-xs font-bold truncate transition-colors ${statusConf.textHex || 'text-[var(--theme-text)]'} group-hover:text-[var(--theme-accent)]`}>
                        {user.name}
                      </span>
                      {shiftInfo && (
                        <span className={`px-1 py-0.2 rounded border text-[9px] font-mono font-bold shrink-0 ${shiftInfo.badgeClass}`}>
                          {shiftInfo.id}
                        </span>
                      )}
                      {isMe ? (
                        <span className="px-1 py-0.2 rounded bg-[var(--theme-accent)]/20 text-[var(--theme-accent)] text-[9px] font-mono font-bold border border-[var(--theme-accent)]/40">
                          YOU
                        </span>
                      ) : (
                        <span className="hidden group-hover:inline-flex items-center gap-0.5 text-[9px] font-mono text-[var(--theme-accent)] font-bold bg-[var(--theme-accent)]/10 px-1 rounded border border-[var(--theme-accent)]/30">
                          <Lock className="w-2.5 h-2.5" />
                          Chat
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] font-sans flex items-center gap-1 truncate">
                      <Shield className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                      <span className="truncate">{user.role || 'Operations Specialist'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLocationFilter(user.station || 'ALL');
                      }}
                      className="text-[9px] text-[var(--theme-text-secondary)] hover:text-emerald-300 font-mono flex items-center gap-1 truncate text-left group/loc mt-0.5"
                      title={`Filter by location: ${user.station}`}
                    >
                      <MapPin className="w-2.5 h-2.5 text-[var(--theme-text-secondary)] group-hover/loc:text-emerald-400 shrink-0" />
                      <span className="truncate">{user.station || 'DXB Central Command'}</span>
                    </button>
                  </div>
                </div>

                {/* Actions: Profile, Direct Chat & Mention */}
                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                  {onShowProfile && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onShowProfile(user);
                      }}
                      className="p-1 text-[var(--theme-text-secondary)] hover:text-sky-400 hover:bg-[var(--theme-hover)] rounded transition-colors shrink-0 cursor-pointer"
                      title={`View profile and Outlook details for ${user.name}`}
                    >
                      <UserCircle2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {!isMe && onStartPrivateChat && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartPrivateChat(user);
                      }}
                      className="px-2 py-1 rounded bg-[var(--theme-accent)]/15 hover:bg-[var(--theme-accent)] text-[var(--theme-accent)] hover:text-[var(--theme-bg)] border border-[var(--theme-accent)]/30 text-[10px] font-mono font-bold transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-sm"
                      title={`Start private direct chat with ${user.name}`}
                    >
                      <Lock className="w-3 h-3 text-[var(--theme-accent)] group-hover:text-[var(--theme-bg)]" />
                      <span className="hidden sm:inline">Direct</span>
                    </button>
                  )}

                  {!isMe && onMentionUser && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onMentionUser(user.name);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-accent)] hover:bg-[var(--theme-hover)] rounded transition-all shrink-0 cursor-pointer"
                      title={`Mention @${user.name}`}
                    >
                      <AtSign className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}

        {filteredUsers.length > visibleUsers.length && (
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="w-full py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-mono font-bold text-[var(--theme-text)] transition-colors"
          >
            Show more ({filteredUsers.length - visibleUsers.length} remaining)
          </button>
        )}
      </div>

      {/* Footer Info */}
      <div className="p-2 border-t border-[var(--theme-border)] bg-[var(--theme-bg)] text-[10px] text-[var(--theme-text-secondary)] font-mono flex items-center justify-between">
        <span className="flex items-center gap-1">
          <Radio className="w-3 h-3 text-emerald-400 animate-pulse" />
          WebSocket Live
        </span>
        <span>AOCC Net</span>
      </div>
    </div>
  );
};
