import React, { useState, useRef, useEffect } from 'react';
import { ChatChannelId, ChatMessage, ChatUser, UserStatus, DirectMessageInfo } from '../types/chat';
import { CHAT_CHANNELS } from '../utils/useChatSocket';
import { WhosOnlinePanel } from './WhosOnlinePanel';
import { ChatOptionsModal } from './ChatOptionsModal';
import { OperatorJoinGate } from './OperatorJoinGate';
import { OperatorQrSyncModal } from './OperatorQrSyncModal';
import { OperatorProfileModal } from './OperatorProfileModal';
import { OPERATIONAL_SHIFTS, normalizeOperationalShift } from '../utils/shiftDirectory';
import { DxbRawFlight } from '../types/flight';
import { useDXBTheme } from '../utils/themeSystem';
import {
  Radio,
  MapPin,
  PlaneLanding,
  AlertTriangle,
  Send,
  Pin,
  Settings,
  Flame,
  Search,
  Hash,
  AtSign,
  Plus,
  Plane,
  Building2,
  CheckCircle2,
  Users,
  PanelRightClose,
  PanelRightOpen,
  Volume2,
  VolumeX,
  LogOut,
  QrCode,
  X,
  ChevronDown,
  Lock,
  MessageSquare,
  UserCircle2,
} from 'lucide-react';

interface ChatViewProps {
  users: ChatUser[];
  messages: ChatMessage[];
  allMessages: ChatMessage[];
  pinnedMessages: ChatMessage[];
  currentChannel: ChatChannelId;
  onSelectChannel: (channel: ChatChannelId) => void;
  currentUser: ChatUser | null;
  hasJoined: boolean;
  onJoin: (profile: {
    name: string;
    role: string;
    station: string;
    status: UserStatus;
    color: string;
    shift?: string;
  }) => void;
  onLogout?: () => void;
  isConnected: boolean;
  typingUsers: string[];
  onSendMessage: (
    text: string,
    options?: {
      urgent?: boolean;
      flightTag?: string;
      standTag?: string;
      gateTag?: string;
      isPrivate?: boolean;
      recipientId?: string;
      recipientName?: string;
    }
  ) => void;
  onUpdateProfile: (updates: Partial<ChatUser>) => void;
  onStatusChange: (status: UserStatus) => void;
  onSetTyping: (isTyping: boolean) => void;
  onPinMessage: (messageId: string, isPinned: boolean) => void;
  liveFlights?: DxbRawFlight[];
  onQuickMap?: (
    stand?: string,
    gate?: string,
    direction?: 'Arrival' | 'Departure',
    flightNumber?: string
  ) => void;
  onSelectFlightModal?: (flight: DxbRawFlight) => void;
  startPrivateChat?: (user: ChatUser) => void;
  closePrivateChat?: (channelId: string) => void;
  activeDmUser?: ChatUser | null;
  directMessages?: DirectMessageInfo[];
  onSendBuzz?: (recipientId?: string, recipientName?: string) => void;
  editMessage?: (messageId: string, newText: string) => void;
  deleteMessage?: (messageId: string) => void;
}

const CHANNEL_ICONS: Record<string, React.ReactNode> = {
  Radio: <Radio className="w-4 h-4" />,
  MapPin: <MapPin className="w-4 h-4" />,
  PlaneLanding: <PlaneLanding className="w-4 h-4" />,
  AlertTriangle: <AlertTriangle className="w-4 h-4 text-rose-400" />,
  Lock: <Lock className="w-4 h-4 text-amber-400" />,
};

export const ChatView: React.FC<ChatViewProps> = ({
  users,
  messages,
  allMessages,
  pinnedMessages,
  currentChannel,
  onSelectChannel,
  currentUser,
  hasJoined,
  onJoin,
  onLogout,
  isConnected,
  typingUsers,
  onSendMessage,
  onUpdateProfile,
  onStatusChange,
  onSetTyping,
  onPinMessage,
  liveFlights = [],
  onQuickMap,
  onSelectFlightModal,
  startPrivateChat,
  closePrivateChat,
  activeDmUser,
  directMessages = [],
  onSendBuzz,
  editMessage,
  deleteMessage,
}) => {
  useDXBTheme();
  const [inputText, setInputText] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{ id: string; userName: string; text: string } | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [flightTag, setFlightTag] = useState('');
  const [standTag, setStandTag] = useState('');
  const [gateTag, setGateTag] = useState('');
  const [showFlightPicker, setShowFlightPicker] = useState(false);
  const [flightSearch, setFlightSearch] = useState('');
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [isQrSyncOpen, setIsQrSyncOpen] = useState(false);
  const [qrSyncInitialMode, setQrSyncInitialMode] = useState<'generate' | 'scan'>('generate');
  const [showOnlineSidebar, setShowOnlineSidebar] = useState(true);
  const [profileUser, setProfileUser] = useState<ChatUser | null>(null);

  // Group renaming and custom channels state
  const [channelNames, setChannelNames] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('dxb_custom_channel_names_v1');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {};
  });

  const [customChannels, setCustomChannels] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('dxb_custom_channels_v1');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const allOperationalChannels = [...CHAT_CHANNELS, ...customChannels];

  const handleRenameCurrentGroup = () => {
    const baseObj = allOperationalChannels.find((c) => c.id === currentChannel) || CHAT_CHANNELS[0];
    const currentName = channelNames[currentChannel] || baseObj.name;
    const newName = window.prompt('Enter new name for this group/channel:', currentName);
    if (newName && newName.trim()) {
      const updated = { ...channelNames, [currentChannel]: newName.trim() };
      setChannelNames(updated);
      try {
        localStorage.setItem('dxb_custom_channel_names_v1', JSON.stringify(updated));
      } catch {}
    }
  };

  const handleCreateNewGroup = () => {
    const groupName = window.prompt('Enter new operational group name:');
    if (groupName && groupName.trim()) {
      const groupId = `group-${Date.now()}`;
      const newCh = {
        id: groupId,
        name: groupName.trim(),
        description: 'Custom operational dispatch group',
        icon: 'Radio',
      };
      const updatedCustom = [...customChannels, newCh];
      setCustomChannels(updatedCustom);
      try {
        localStorage.setItem('dxb_custom_channels_v1', JSON.stringify(updatedCustom));
      } catch {}
      onSelectChannel(groupId as any);
    }
  };

  // Mobile navigation drawers
  const [showMobileChannels, setShowMobileChannels] = useState(false);
  const [showMobileOnline, setShowMobileOnline] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
      }
    };
  }, []);

  // Auto-scroll on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // If operator has not set their name yet, require them to join first
  if (!hasJoined) {
    return (
      <div className="flex flex-col h-[calc(100vh-8.5rem)] min-h-[580px] bg-[var(--theme-bg)] border border-[var(--theme-border)]/90 rounded-2xl overflow-hidden shadow-2xl items-center justify-center p-4 relative">
        <div className="absolute top-4 right-4 flex items-center gap-2">
          <button
            onClick={() => {
              setQrSyncInitialMode('scan');
              setIsQrSyncOpen(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-mono text-xs border border-emerald-500/40 transition-colors flex items-center gap-1.5"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Scan QR Code to Sync Operator ID</span>
          </button>
        </div>

        <OperatorJoinGate
          onJoin={onJoin}
          initialProfile={currentUser}
          onlineCount={users.length}
        />

        <OperatorQrSyncModal
          isOpen={isQrSyncOpen}
          onClose={() => setIsQrSyncOpen(false)}
          currentUser={currentUser}
          initialMode={qrSyncInitialMode}
          onSyncProfile={(profile) => {
            onJoin(profile);
            setIsQrSyncOpen(false);
          }}
        />
      </div>
    );
  }

  const isDm = currentChannel.startsWith('dm:');
  const targetDmUser = isDm
    ? activeDmUser || directMessages.find((d) => d.channelId === currentChannel)?.user || users.find((u) => currentChannel.includes(u.id)) || null
    : null;

  const currentChannelObj = isDm
    ? {
        id: currentChannel,
        name: targetDmUser?.name ? `Direct: ${targetDmUser.name}` : 'Private Direct Message',
        description: targetDmUser
          ? `1-on-1 confidential operational chat with ${targetDmUser.name} (${targetDmUser.role})`
          : 'Confidential 1-on-1 operational chat',
        icon: 'Lock',
        isUrgent: false,
        isPrivate: true,
      }
    : (() => {
        const shiftChannel = OPERATIONAL_SHIFTS.find((s) => s.channelId === currentChannel);
        if (shiftChannel) {
          const onlineCount = users.filter((u) => normalizeOperationalShift(u.shift) === shiftChannel.id).length;
          return {
            id: shiftChannel.channelId,
            name: `Shift ${shiftChannel.id}`,
            description: `${shiftChannel.description} · ${onlineCount} online`,
            icon: 'Radio',
            isUrgent: false,
            isPrivate: false,
          };
        }
        const found = allOperationalChannels.find((c) => c.id === currentChannel) || CHAT_CHANNELS[0];
        return {
          ...found,
          name: channelNames[found.id] || found.name,
        };
      })();

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() && !flightTag && !standTag && !gateTag) return;

    onSendMessage(inputText, {
      urgent: isUrgent,
      flightTag: flightTag || undefined,
      standTag: standTag || undefined,
      gateTag: gateTag || undefined,
      isPrivate: isDm,
      recipientId: targetDmUser?.id,
      recipientName: targetDmUser?.name,
      replyTo: replyingTo || undefined,
    } as any);

    setInputText('');
    setReplyingTo(null);
    setIsUrgent(false);
    setFlightTag('');
    setStandTag('');
    setGateTag('');
    onSetTyping(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputText(e.target.value);

    // Typing status throttle
    onSetTyping(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      onSetTyping(false);
    }, 2500);
  };

  const handleQuickTemplate = (templateText: string, urgent?: boolean) => {
    onSendMessage(templateText, { urgent: !!urgent });
  };

  const handleMention = (userName: string) => {
    setInputText((prev) => `${prev} @${userName} `.trimStart());
  };

  const filteredFlightsForPicker = liveFlights
    .filter((f) => {
      if (!flightSearch.trim()) return true;
      const q = flightSearch.toLowerCase().trim();
      return (
        f.flightNumber?.toLowerCase().includes(q) ||
        f.origin_iata?.toLowerCase().includes(q) ||
        f.aircraftParkingPosition?.toLowerCase().includes(q) ||
        f.gateNumber?.toLowerCase().includes(q)
      );
    })
    .slice(0, 10);

  return (
    <div className="flex h-[calc(100vh-8.5rem)] min-h-[550px] bg-[var(--theme-bg)] border border-[var(--theme-border)]/90 rounded-2xl overflow-hidden shadow-2xl relative">
      {/* 1. Left Channels Sidebar (Desktop Only) */}
      <div className="hidden md:flex w-64 bg-[var(--theme-card)]/95 border-r border-[var(--theme-border)] flex-col shrink-0">
        {/* Header */}
        <div className="p-3.5 border-b border-[var(--theme-border)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/10 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Radio className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <h2 className="text-xs font-bold text-[var(--theme-text)] font-mono uppercase tracking-wider">
                Chat
              </h2>
              <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {isConnected ? 'LIVE CONNECTED' : 'RECONNECTING...'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                setQrSyncInitialMode('generate');
                setIsQrSyncOpen(true);
              }}
              className="p-1.5 text-[var(--theme-text-secondary)] hover:text-amber-400 rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
              title="Mobile Sync QR Code"
            >
              <QrCode className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsOptionsOpen(true)}
              className="p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
              title="Chat Options & Profile"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Channels List */}
        <div className="p-2 space-y-1 flex-1 overflow-y-auto">
          <div className="px-2 py-1 text-[10px] font-bold text-[var(--theme-text-secondary)] uppercase font-mono tracking-wider flex items-center justify-between">
            <span>Operational Channels</span>
            <button
              onClick={handleCreateNewGroup}
              className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/40 text-[10px] font-mono font-bold flex items-center gap-0.5 cursor-pointer"
              title="Create New Operational Group"
            >
              <Plus className="w-3 h-3" />
              <span>New Group</span>
            </button>
          </div>
          {allOperationalChannels.map((ch) => {
            const isSelected = ch.id === currentChannel;
            const displayName = channelNames[ch.id] || ch.name;
            const channelMsgCount = allMessages.filter((m) => m.channel === ch.id).length;
            const hasUrgent = allMessages.some((m) => m.channel === ch.id && m.urgent);

            return (
              <button
                key={ch.id}
                onClick={() => onSelectChannel(ch.id)}
                className={`w-full p-2 rounded-xl text-left transition-all flex items-center justify-between group ${
                  isSelected
                    ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]/60 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-amber-500/20 text-amber-300'
                        : ch.isUrgent
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] group-hover:text-[var(--theme-text)]'
                    }`}
                  >
                    {CHANNEL_ICONS[ch.icon] || <Hash className="w-3.5 h-3.5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs truncate flex items-center gap-1.5">
                      <span className="truncate">{displayName}</span>
                      {hasUrgent && (
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                      )}
                    </div>
                  </div>
                </div>

                <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] bg-[var(--theme-bg)] px-1.5 py-0.5 rounded border border-[var(--theme-border)] shrink-0">
                  {channelMsgCount}
                </span>
              </button>
            );
          })}

            {/* Shift Team Channels Section */}
            <div className="pt-3 border-t border-[var(--theme-border)]/60 mt-2">
              <div className="px-2 py-1 text-[10px] font-bold text-[var(--theme-text-secondary)] uppercase font-mono tracking-wider flex items-center justify-between">
                <span>Shift Teams</span>
                <span className="text-[9px] text-[var(--theme-text-secondary)]">4 SHIFTS</span>
              </div>
              {OPERATIONAL_SHIFTS.map((sh) => {
                const channelId = sh.channelId;
                const isSelected = currentChannel === channelId;
                const onlineCount = users.filter((u) => normalizeOperationalShift(u.shift) === sh.id).length;
                const msgCount = allMessages.filter((m) => m.channel === channelId).length;
                const isMyShift = normalizeOperationalShift(currentUser?.shift) === sh.id;
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => onSelectChannel(channelId)}
                    className={`w-full p-2 rounded-xl text-left transition-all flex items-center justify-between gap-1 ${
                      isSelected
                        ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold shadow-sm'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]/60 border border-transparent'
                    }`}
                    title={sh.description}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: sh.color }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs truncate flex items-center gap-1.5">
                          <span className="truncate">{sh.id}</span>
                          {isMyShift && (
                            <span className="px-1 py-0 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[8px] font-mono font-bold shrink-0">
                              MY SHIFT
                            </span>
                          )}
                        </div>
                        <div className="text-[9px] text-[var(--theme-text-secondary)] font-mono">
                          {onlineCount} online · {msgCount} msgs
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Direct Messages Section */}
            <div className="pt-3 border-t border-[var(--theme-border)]/60 mt-2">
              <div className="px-2 py-1 text-[10px] font-bold text-[var(--theme-text-secondary)] uppercase font-mono tracking-wider flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-amber-400" />
                  <span>Private Direct Messages</span>
                </span>
                {directMessages.length > 0 && (
                  <span className="text-[10px] font-mono text-amber-400/90 bg-amber-500/10 px-1.5 py-0.2 rounded border border-amber-500/30">
                    {directMessages.length}
                  </span>
                )}
              </div>

              {directMessages.length === 0 ? (
                <div className="px-2.5 py-2 text-[11px] text-[var(--theme-text-secondary)] font-sans leading-tight">
                  Click any online operator in the roster to start a private 1-on-1 chat.
                </div>
              ) : (
                <div className="space-y-1 mt-1">
                  {directMessages.map((dm) => {
                    const isSelected = dm.channelId === currentChannel;
                    return (
                      <div
                        key={dm.channelId}
                        className={`w-full p-2 rounded-xl text-left transition-all flex items-center justify-between group ${
                          isSelected
                            ? 'bg-amber-500/15 border border-amber-500/40 text-amber-400 font-bold shadow-sm'
                            : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]/60 border border-transparent'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectChannel(dm.channelId)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="relative shrink-0">
                            <div
                              className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-[var(--theme-on-warning)] font-mono shadow"
                              style={{ backgroundColor: dm.user.color || '#10b981' }}
                            >
                              {dm.user.name.charAt(0).toUpperCase()}
                            </div>
                            <span
                              className={`w-2 h-2 rounded-full absolute -bottom-0.5 -right-0.5 border border-[var(--theme-card)] ${
                                dm.user.status === 'online'
                                  ? 'bg-emerald-400 animate-pulse'
                                  : dm.user.status === 'at_gate'
                                  ? 'bg-amber-400'
                                  : dm.user.status === 'busy'
                                  ? 'bg-rose-400'
                                  : 'bg-[var(--theme-text-secondary)]'
                              }`}
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="text-xs truncate flex items-center gap-1">
                              <span className="truncate">{dm.user.name}</span>
                            </div>
                            <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono truncate font-normal">
                              {dm.user.station || dm.user.role}
                            </div>
                          </div>
                        </button>

                        <div className="relative z-10 flex items-center gap-1 shrink-0 ml-1">
                          {(dm.unreadCount || 0) > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-[var(--theme-on-accent)] text-[9px] font-mono font-bold animate-pulse">
                              {dm.unreadCount}
                            </span>
                          )}
                          {closePrivateChat && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                closePrivateChat(dm.channelId);
                              }}
                              className="opacity-0 group-hover:opacity-100 p-1 text-[var(--theme-text-secondary)] hover:text-rose-400 rounded transition-opacity"
                              title="Close Private Chat"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
            </div>
        </div>

        {/* Current Operator Profile Preview Box */}
        {currentUser && (
          <div className="p-3 border-t border-[var(--theme-border)] bg-[var(--theme-bg)]/60 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-[var(--theme-on-warning)] shrink-0 relative"
                style={{ backgroundColor: currentUser.color || '#38bdf8' }}
              >
                {currentUser.name.charAt(0).toUpperCase()}
                <span className="w-2 h-2 rounded-full absolute -bottom-0.5 -right-0.5 border border-[var(--theme-card)] bg-emerald-400 animate-pulse" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--theme-text)] truncate">{currentUser.name}</div>
                <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono truncate">{currentUser.role}</div>
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              <button
                onClick={() => {
                  setQrSyncInitialMode('generate');
                  setIsQrSyncOpen(true);
                }}
                className="text-[var(--theme-text-secondary)] hover:text-amber-400 p-1.5 rounded hover:bg-[var(--theme-card-secondary)] transition-colors"
                title="Mobile QR Sync"
              >
                <QrCode className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setProfileUser(currentUser)}
                className="text-[var(--theme-text-secondary)] hover:text-sky-400 p-1.5 rounded hover:bg-[var(--theme-card-secondary)] transition-colors"
                title="View My Profile & Outlook Details"
              >
                <UserCircle2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setIsOptionsOpen(true)}
                className="text-[var(--theme-text-secondary)] hover:text-amber-400 p-1.5 rounded hover:bg-[var(--theme-card-secondary)] transition-colors"
                title="Edit Profile & Options"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
              {onLogout && (
                <button
                  onClick={onLogout}
                  className="text-[var(--theme-text-secondary)] hover:text-rose-400 p-1.5 rounded hover:bg-[var(--theme-card-secondary)] transition-colors"
                  title="Sign Out / End Shift"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 2. Center Chat Stream & Composer (Fully Responsive Mobile + Desktop) */}
      <div className="flex-1 flex flex-col min-w-0 bg-[var(--theme-bg)] relative">
        {/* Channel Header (with Mobile Drawer Controls) */}
        <div className="h-14 px-3 sm:px-4 border-b border-[var(--theme-border)] bg-[var(--theme-card)]/60 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {/* Mobile Channel Switcher Button */}
            <button
              type="button"
              onClick={() => setShowMobileChannels(!showMobileChannels)}
              className="md:hidden p-1.5 rounded-lg bg-[var(--theme-card-secondary)] text-amber-400 border border-[var(--theme-border)] hover:bg-[var(--theme-hover)] flex items-center gap-1 shrink-0"
              title="Switch Operational Channel"
            >
              {isDm ? <Lock className="w-4 h-4 text-amber-400" /> : <Radio className="w-4 h-4" />}
              <ChevronDown className="w-3 h-3 text-[var(--theme-text-secondary)]" />
            </button>

            {isDm ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative shrink-0">
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black text-[var(--theme-on-warning)] font-mono shadow"
                    style={{ backgroundColor: targetDmUser?.color || '#10b981' }}
                  >
                    {(targetDmUser?.name || 'O').charAt(0).toUpperCase()}
                  </div>
                  <span
                    className={`w-2.5 h-2.5 rounded-full absolute -bottom-0.5 -right-0.5 border border-[var(--theme-card)] ${
                      targetDmUser?.status === 'online'
                        ? 'bg-emerald-400 animate-pulse'
                        : targetDmUser?.status === 'at_gate'
                        ? 'bg-amber-400'
                        : targetDmUser?.status === 'busy'
                        ? 'bg-rose-400'
                        : 'bg-[var(--theme-text-secondary)]'
                    }`}
                  />
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold text-[var(--theme-text)] font-sans truncate">
                      {targetDmUser?.name || 'AOCC Operator'}
                    </span>
                    <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-mono font-bold border border-amber-500/40 flex items-center gap-1 shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      PRIVATE 1-ON-1
                    </span>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-[var(--theme-text-secondary)] truncate">
                    {targetDmUser?.role || 'Operations Controller'} · {targetDmUser?.station || 'DXB Central Command'}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="hidden sm:flex w-7 h-7 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] items-center justify-center text-amber-400 shrink-0">
                  {CHANNEL_ICONS[currentChannelObj.icon] || <Hash className="w-4 h-4" />}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowMobileChannels(!showMobileChannels)}
                      className="text-xs sm:text-sm font-bold text-[var(--theme-text)] font-sans truncate hover:text-amber-300 flex items-center gap-1 text-left"
                    >
                      <span className="truncate">#{currentChannelObj.name}</span>
                      <ChevronDown className="w-3 h-3 text-[var(--theme-text-secondary)] md:hidden shrink-0" />
                    </button>

                    {currentChannelObj.isUrgent && (
                      <span className="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 text-[9px] sm:text-[10px] font-mono font-bold border border-rose-500/40 shrink-0">
                        PRIORITY
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={handleRenameCurrentGroup}
                      className="px-2 py-0.5 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-400 text-[10px] font-mono border border-[var(--theme-border)] transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                      title="Rename Group"
                    >
                      <span>Rename Group</span>
                    </button>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-[var(--theme-text-secondary)] truncate">
                    {currentChannelObj.description}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {isDm && (
              <button
                type="button"
                onClick={() => onSelectChannel('aocc-general')}
                className="px-2 sm:px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] border border-[var(--theme-border)] text-[11px] font-mono font-semibold transition-colors flex items-center gap-1.5 shrink-0"
                title="Switch back to AOCC General Channel"
              >
                <Radio className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">To #General</span>
              </button>
            )}

            {/* QR Sync Button */}
            <button
              onClick={() => {
                setQrSyncInitialMode('generate');
                setIsQrSyncOpen(true);
              }}
              className="p-1.5 text-[var(--theme-text-secondary)] hover:text-amber-400 rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors flex items-center gap-1 text-xs font-mono"
              title="Mobile QR Device Sync"
            >
              <QrCode className="w-4 h-4 text-amber-400" />
              <span className="hidden lg:inline text-[var(--theme-text-secondary)] text-[11px]">QR Sync</span>
            </button>

            {/* Mobile Who's Online Button */}
            <button
              onClick={() => setShowMobileOnline(!showMobileOnline)}
              className="md:hidden px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] flex items-center gap-1 text-xs font-mono"
            >
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              <span>{users.length}</span>
            </button>

            {/* Toggle Desktop Right Online Sidebar */}
            <button
              onClick={() => setShowOnlineSidebar(!showOnlineSidebar)}
              className="hidden md:flex p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
              title={showOnlineSidebar ? "Hide Who's Online" : "Show Who's Online"}
            >
              {showOnlineSidebar ? (
                <PanelRightClose className="w-4 h-4 text-amber-400" />
              ) : (
                <PanelRightOpen className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Pinned Messages Bar */}
        {pinnedMessages.length > 0 && !isDm && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 px-3 py-1.5 flex items-center gap-2 overflow-x-auto text-xs shrink-0">
            <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[10px] font-mono font-bold text-amber-300 uppercase shrink-0">
              PINNED ({pinnedMessages.length}):
            </span>
            <div className="flex items-center gap-3 overflow-x-auto scrollbar-none font-sans text-[11px] text-[var(--theme-text)]">
              {pinnedMessages.map((pm) => (
                <div key={pm.id} className="flex items-center gap-1 whitespace-nowrap bg-[var(--theme-card)] px-2 py-0.5 rounded border border-[var(--theme-border)]">
                  <span className="font-bold text-amber-300">{pm.userName}:</span>
                  <span className="truncate max-w-[200px]">{pm.text}</span>
                  <button
                    onClick={() => onPinMessage(pm.id, false)}
                    className="text-[var(--theme-text-secondary)] hover:text-rose-400 ml-1"
                    title="Unpin Message"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Messages Stream Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5 font-sans">
          {isDm && (
            <div className="mx-auto my-1 max-w-lg p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center animate-in fade-in">
              <div className="flex items-center justify-center gap-1.5 text-amber-300 font-bold text-xs mb-1">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                <span>1-on-1 Confidential Operational Channel</span>
              </div>
              <p className="text-[11px] text-[var(--theme-text-secondary)]">
                You are chatting privately with <strong className="text-[var(--theme-text)]">{targetDmUser?.name || 'Operator'}</strong> ({targetDmUser?.role || 'AOCC'}). Only the two of you have access to these messages.
              </p>
            </div>
          )}

          {(() => {
            const displayMessages = messages.filter((m) => !m.isSystem && m.userName !== 'AOCC System');
            if (displayMessages.length === 0) {
              return (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[var(--theme-text-secondary)] font-mono text-xs space-y-2">
                  {isDm ? (
                    <>
                      <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-2">
                        <Lock className="w-6 h-6" />
                      </div>
                      <h4 className="text-sm font-bold text-[var(--theme-text)] font-sans">
                        Private direct chat with {targetDmUser?.name || 'Operator'}
                      </h4>
                      <p className="text-[11px] text-[var(--theme-text-secondary)] max-w-sm">
                        Send real-time gate clearances, stand coordination, or shift handovers privately.
                      </p>
                    </>
                  ) : (
                    <>
                      <Radio className="w-8 h-8 text-[var(--theme-text-secondary)] animate-pulse" />
                      <p>No operational broadcasts in #{currentChannelObj.name} yet.</p>
                      <p className="text-[11px] text-[var(--theme-text-secondary)]">Send an operational message or stand update below.</p>
                    </>
                  )}
                </div>
              );
            }
            return displayMessages.map((m) => {
              const isMe = m.userId === currentUser?.id;
              return (
                <div
                  key={m.id}
                  className={`flex flex-col gap-1 transition-all ${
                    m.isSystem
                      ? 'items-center my-2'
                      : isMe
                      ? 'items-end'
                      : 'items-start'
                  }`}
                >
                  {/* System Broadcast Message */}
                  {m.isSystem ? (
                    <div className="px-3 py-1 rounded-full bg-[var(--theme-card)] border border-[var(--theme-border)] text-[11px] font-mono text-[var(--theme-text-secondary)] text-center max-w-lg">
                      {m.text}
                    </div>
                  ) : (
                    <div
                      className={`max-w-[85%] sm:max-w-xl rounded-2xl p-3 text-xs leading-relaxed shadow-sm relative group ${
                        m.urgent
                          ? 'bg-rose-500/15 border border-rose-500/40 text-[var(--theme-text)]'
                          : isMe
                          ? 'bg-amber-500/15 border border-amber-500/30 text-[var(--theme-text)]'
                          : 'bg-[var(--theme-card)]/90 border border-[var(--theme-border)] text-[var(--theme-text)]'
                      }`}
                    >
                      {/* Operator Identity Line */}
                      <div className="flex items-center justify-between gap-3 text-[10px] font-mono mb-1 border-b border-[var(--theme-border)]/60 pb-1">
                        <div className="flex items-center gap-1.5 font-bold min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: m.userColor || '#38bdf8' }}
                          />
                          <span className="text-[var(--theme-text)] truncate">{m.userName}</span>
                          <span className="text-[var(--theme-text-secondary)] font-normal truncate">
                            ({m.userRole} · {m.userStation})
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 text-[var(--theme-text-secondary)]">
                          <span>
                            {new Date(m.timestamp).toLocaleTimeString('en-GB', {
                              timeZone: 'Asia/Dubai',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {!isDm && (
                            <button
                              onClick={() => onPinMessage(m.id, !m.isPinned)}
                              className={`p-0.5 rounded opacity-60 group-hover:opacity-100 hover:text-amber-400 transition-opacity ${
                                m.isPinned ? 'text-amber-400 opacity-100' : ''
                              }`}
                              title={m.isPinned ? 'Unpin' : 'Pin Message'}
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Flight / Stand Tags */}
                      {(m.flightTag || m.standTag || m.gateTag) && (
                        <div className="flex items-center gap-1.5 flex-wrap my-1.5">
                          {m.flightTag && (
                            <button
                              onClick={() => {
                                const matched = liveFlights.find(
                                  (f) => f.flightNumber?.toUpperCase() === m.flightTag?.toUpperCase()
                                );
                                if (matched && onSelectFlightModal) onSelectFlightModal(matched);
                              }}
                              className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-mono font-bold hover:underline flex items-center gap-1"
                            >
                              <Plane className="w-3 h-3" />
                              <span>{m.flightTag}</span>
                            </button>
                          )}
                          {m.standTag && (
                            <button
                              onClick={() => {
                                if (onQuickMap) onQuickMap(m.standTag, m.gateTag, 'Arrival', m.flightTag);
                              }}
                              className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40 text-[10px] font-mono font-bold hover:underline flex items-center gap-1"
                            >
                              <Building2 className="w-3 h-3" />
                              <span>Stand {m.standTag}</span>
                            </button>
                          )}
                          {m.gateTag && (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold">
                              Gate {m.gateTag}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Quoted Reply if present */}
                      {m.replyTo && (
                        <div className="mb-2 p-2 rounded-lg bg-[var(--theme-bg)]/60 border-l-2 border-amber-400 text-[11px] text-[var(--theme-text-secondary)] font-sans">
                          <div className="font-bold text-amber-300 text-[10px] font-mono">{m.replyTo.userName}</div>
                          <div className="truncate">{m.replyTo.text}</div>
                        </div>
                      )}

                      {/* Broadcast Text or Edit Form */}
                      {editingMessageId === m.id ? (
                        <div className="flex flex-col gap-2 mt-1">
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg p-2 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-400 font-sans"
                            rows={2}
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (editMessage && editText.trim()) {
                                  editMessage(m.id, editText.trim());
                                  setEditingMessageId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-amber-500 text-[var(--theme-on-warning)] font-bold text-[10px] font-mono cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMessageId(null)}
                              className="px-2 py-1 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] text-[10px] font-mono cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="whitespace-pre-wrap break-words text-xs sm:text-sm font-sans font-normal leading-normal">
                          {m.text}
                          {m.editedAt && (
                            <span className="text-[9px] text-[var(--theme-text-secondary)] italic ml-1.5 font-mono">(edited)</span>
                          )}
                        </div>
                      )}

                      {/* Message Action Toolbar on Hover */}
                      <div className="flex items-center gap-1.5 mt-2 pt-1 border-t border-[var(--theme-border)]/40 opacity-0 group-hover:opacity-100 transition-opacity text-[10px] font-mono">
                        <button
                          type="button"
                          onClick={() => setReplyingTo({ id: m.id, userName: m.userName, text: m.text })}
                          className="text-[var(--theme-text-secondary)] hover:text-amber-400 px-1.5 py-0.5 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] cursor-pointer"
                          title="Reply to message"
                        >
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(m.text);
                          }}
                          className="text-[var(--theme-text-secondary)] hover:text-emerald-400 px-1.5 py-0.5 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] cursor-pointer"
                          title="Copy message text"
                        >
                          Copy
                        </button>
                        {isMe && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMessageId(m.id);
                                setEditText(m.text);
                              }}
                              className="text-[var(--theme-text-secondary)] hover:text-sky-400 px-1.5 py-0.5 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] cursor-pointer"
                              title="Edit message"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                deleteMessage?.(m.id);
                              }}
                              className="text-[var(--theme-text-secondary)] hover:text-rose-400 px-1.5 py-0.5 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] cursor-pointer"
                              title="Delete message"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            });
          })()}
          <div ref={messagesEndRef} />
        </div>

        {/* Typing Indicator Bar */}
        {typingUsers.length > 0 && (
          <div className="px-4 py-1 bg-[var(--theme-card)]/80 border-t border-[var(--theme-border)] text-[10px] text-amber-400 font-mono flex items-center gap-1.5 shrink-0 animate-pulse">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            <span>
              {typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing operational update...
            </span>
          </div>
        )}

        {/* 3. Composer Input Bar (Fixed for Mobile & Touch) */}
        <div className="p-2 sm:p-3 border-t border-[var(--theme-border)] bg-[var(--theme-card)] shrink-0">
          {/* Active Tags Ribbon */}
          {(flightTag || standTag || gateTag) && (
            <div className="flex items-center gap-1.5 mb-2 overflow-x-auto pb-1 text-xs">
              <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase font-bold shrink-0">Attached:</span>
              {flightTag && (
                <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/50 text-[10px] font-mono font-bold flex items-center gap-1">
                  Flight: {flightTag}
                  <button onClick={() => setFlightTag('')} className="hover:text-[var(--theme-text)] ml-1 font-bold">×</button>
                </span>
              )}
              {standTag && (
                <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/50 text-[10px] font-mono font-bold flex items-center gap-1">
                  Stand: {standTag}
                  <button onClick={() => setStandTag('')} className="hover:text-[var(--theme-text)] ml-1 font-bold">×</button>
                </span>
              )}
              {gateTag && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 text-[10px] font-mono font-bold flex items-center gap-1">
                  Gate: {gateTag}
                  <button onClick={() => setGateTag('')} className="hover:text-[var(--theme-text)] ml-1 font-bold">×</button>
                </span>
              )}
            </div>
          )}

          {/* Active Reply Banner */}
          {replyingTo && (
            <div className="bg-[var(--theme-bg)] border-l-4 border-amber-500 px-3 py-1.5 rounded-r-xl flex items-center justify-between text-xs mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-amber-400 font-mono text-[11px]">Replying to {replyingTo.userName}:</span>
                <span className="text-[var(--theme-text-secondary)] truncate font-sans text-xs">{replyingTo.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handleSend} className="flex items-center gap-1.5 sm:gap-2">
            {/* Tag / Flight Selector Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowFlightPicker(!showFlightPicker)}
                className={`p-2 rounded-lg border transition-colors flex items-center gap-1 text-xs font-mono font-bold ${
                  showFlightPicker
                    ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
                    : 'bg-[var(--theme-bg)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
                }`}
                title="Attach Flight or Stand Tag"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Tag</span>
              </button>

              {/* Flight / Stand Picker dropdown */}
              {showFlightPicker && (
                <div className="absolute bottom-12 left-0 w-72 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3 shadow-2xl z-50 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--theme-text)] font-mono">Attach Live DXB Flight</span>
                    <button onClick={() => setShowFlightPicker(false)} className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]">×</button>
                  </div>
                  <input
                    type="text"
                    value={flightSearch}
                    onChange={(e) => setFlightSearch(e.target.value)}
                    placeholder="Search flight # or origin..."
                    className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500 font-mono"
                  />
                  <div className="max-h-48 overflow-y-auto divide-y divide-[var(--theme-border)] space-y-1">
                    {filteredFlightsForPicker.map((f, idx) => (
                      <button
                        key={`${f.aodbUniqueField || f.flightNumber || 'chatf'}-${idx}`}
                        type="button"
                        onClick={() => {
                          setFlightTag(f.flightNumber);
                          if (f.aircraftParkingPosition) setStandTag(f.aircraftParkingPosition);
                          if (f.gateNumber) setGateTag(f.gateNumber);
                          setShowFlightPicker(false);
                        }}
                        className="w-full p-1.5 rounded text-left hover:bg-[var(--theme-card-secondary)] flex items-center justify-between text-xs group"
                      >
                        <div>
                          <div className="font-bold text-amber-300 font-mono">{f.flightNumber}</div>
                          <div className="text-[10px] text-[var(--theme-text-secondary)]">{f.origin_iata || 'DXB'} → {f.destination_iata || 'DXB'}</div>
                        </div>
                        <div className="text-right font-mono text-[10px] text-[var(--theme-text-secondary)]">
                          {f.aircraftParkingPosition && <span>Stand {f.aircraftParkingPosition}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Urgent Toggle Button */}
            <button
              type="button"
              onClick={() => setIsUrgent(!isUrgent)}
              className={`p-2 rounded-lg border transition-colors flex items-center gap-1 text-xs font-mono font-bold shrink-0 ${
                isUrgent
                  ? 'bg-rose-500 text-[var(--theme-on-accent)] border-rose-400 animate-pulse'
                  : 'bg-[var(--theme-bg)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-rose-400 hover:bg-[var(--theme-card-secondary)]'
              }`}
              title="Toggle Urgent Broadcast"
            >
              <Flame className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Urgent</span>
            </button>

            {/* Main Text Input (text-sm / 16px font size to prevent iOS zoom) */}
            <input
              type="text"
              value={inputText}
              onChange={handleInputChange}
              placeholder={isDm ? `Private message to @${targetDmUser?.name || 'operator'}...` : `Message #${currentChannelObj.name}...`}
              className="flex-1 bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-sm text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-sans min-w-0"
            />

            {/* Buzz Button */}
            <button
              type="button"
              onClick={() => {
                if (onSendBuzz) {
                  onSendBuzz(targetDmUser?.id, targetDmUser?.name);
                }
              }}
              className="px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-400 font-mono font-bold text-xs transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-sm active:scale-95"
              title="Buzz / Poke chat peer for attention"
            >
              <span>⚡ Buzz</span>
            </button>

            {/* Send Button */}
            <button
              type="submit"
              disabled={!inputText.trim() && !flightTag && !standTag}
              className="px-3.5 sm:px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:hover:bg-amber-500 text-[var(--theme-on-warning)] font-bold text-xs transition-colors flex items-center gap-1.5 shadow-sm shrink-0"
            >
              {isDm ? <Lock className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isDm ? 'Send DM' : 'Broadcast'}</span>
            </button>
          </form>
        </div>
      </div>

      {/* 3. Right Sidebar: Who's Online (Desktop Only) */}
      {showOnlineSidebar && (
        <div className="hidden md:flex w-64 bg-[var(--theme-card)]/95 border-l border-[var(--theme-border)] flex-col shrink-0">
          <WhosOnlinePanel
            users={users}
            currentUser={currentUser}
            onMentionUser={handleMention}
            onStartPrivateChat={(target) => {
              if (startPrivateChat) startPrivateChat(target);
            }}
            onStatusChange={onStatusChange}
            onShowProfile={(u) => setProfileUser(u)}
          />
        </div>
      )}

      {/* MOBILE CHANNELS SWITCHER SHEET */}
      {showMobileChannels && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[var(--theme-modal)] border-t border-[var(--theme-border)] rounded-t-2xl p-4 max-h-[80vh] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--theme-border)] pb-2">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold text-[var(--theme-text)] font-sans uppercase">Select Channel / Chat</h3>
              </div>
              <button onClick={() => setShowMobileChannels(false)} className="p-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold text-[var(--theme-text-secondary)] uppercase font-mono px-1">
                Operational Channels
              </div>
              <div className="text-[10px] font-bold text-[var(--theme-text-secondary)] uppercase font-mono px-1 pt-2">
                Shift Teams
              </div>
              {OPERATIONAL_SHIFTS.map((sh) => {
                const isSelected = currentChannel === sh.channelId;
                const onlineCount = users.filter((u) => normalizeOperationalShift(u.shift) === sh.id).length;
                return (
                  <button
                    key={sh.id}
                    onClick={() => {
                      onSelectChannel(sh.channelId);
                      setShowMobileChannels(false);
                    }}
                    className={`w-full p-2.5 rounded-xl text-left transition-all flex items-center justify-between ${
                      isSelected
                        ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold'
                        : 'bg-[var(--theme-bg)] text-[var(--theme-text)] border border-[var(--theme-border)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: sh.color }} />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">Shift {sh.id}</div>
                        <div className="text-[10px] opacity-80 truncate">{onlineCount} online · {sh.description}</div>
                      </div>
                    </div>
                  </button>
                );
              })}

              {CHAT_CHANNELS.map((ch) => {
                const isSelected = ch.id === currentChannel;
                return (
                  <button
                    key={ch.id}
                    onClick={() => {
                      onSelectChannel(ch.id);
                      setShowMobileChannels(false);
                    }}
                    className={`w-full p-2.5 rounded-xl text-left transition-all flex items-center justify-between ${
                      isSelected
                        ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold'
                        : 'bg-[var(--theme-bg)] text-[var(--theme-text)] border border-[var(--theme-border)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="shrink-0">{CHANNEL_ICONS[ch.icon] || <Hash className="w-4 h-4" />}</div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">#{ch.name}</div>
                        <div className="text-[10px] opacity-80 truncate">{ch.description}</div>
                      </div>
                    </div>
                  </button>
                );
              })}

              {directMessages.length > 0 && (
                <>
                  <div className="text-[10px] font-bold text-amber-400 uppercase font-mono px-1 pt-2 flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span>Direct Messages ({directMessages.length})</span>
                  </div>
                  {directMessages.map((dm) => {
                    const isSelected = dm.channelId === currentChannel;
                    return (
                      <button
                        key={dm.channelId}
                        onClick={() => {
                          onSelectChannel(dm.channelId);
                          setShowMobileChannels(false);
                        }}
                        className={`w-full p-2.5 rounded-xl text-left transition-all flex items-center justify-between ${
                          isSelected
                            ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold'
                            : 'bg-[var(--theme-bg)] text-[var(--theme-text)] border border-[var(--theme-border)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-[var(--theme-on-warning)] font-mono shrink-0"
                            style={{ backgroundColor: dm.user.color || '#10b981' }}
                          >
                            {dm.user.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{dm.user.name}</div>
                            <div className="text-[10px] opacity-80 truncate">{dm.user.role} · {dm.user.station}</div>
                          </div>
                        </div>
                        {(dm.unreadCount || 0) > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-[var(--theme-on-accent)] text-[9px] font-mono font-bold animate-pulse">
                            {dm.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MOBILE WHO'S ONLINE SHEET */}
      {showMobileOnline && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[var(--theme-modal)] border-t border-[var(--theme-border)] rounded-t-2xl p-4 max-h-[80vh] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--theme-border)] pb-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-[var(--theme-text)] font-sans uppercase">Online Roster ({users.length})</h3>
              </div>
              <button onClick={() => setShowMobileOnline(false)} className="p-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <WhosOnlinePanel
              users={users}
              currentUser={currentUser}
              onMentionUser={(name) => {
                handleMention(name);
                setShowMobileOnline(false);
              }}
              onStartPrivateChat={(target) => {
                if (startPrivateChat) startPrivateChat(target);
                setShowMobileOnline(false);
              }}
              onStatusChange={onStatusChange}
              onShowProfile={(u) => setProfileUser(u)}
            />
          </div>
        </div>
      )}

      {/* Operator Profile & Microsoft Outlook Modal */}
      <OperatorProfileModal
        user={profileUser}
        currentUser={currentUser}
        onClose={() => setProfileUser(null)}
      />

      {/* Chat Options Modal */}
      <ChatOptionsModal
        isOpen={isOptionsOpen}
        onClose={() => setIsOptionsOpen(false)}
        currentUser={currentUser}
        onUpdateProfile={onUpdateProfile}
        onSelectQuickTemplate={handleQuickTemplate}
        onLogout={onLogout}
        messages={messages}
        currentChannelName={currentChannelObj.name}
      />

      {/* Operator QR Device Sync Modal */}
      <OperatorQrSyncModal
        isOpen={isQrSyncOpen}
        onClose={() => setIsQrSyncOpen(false)}
        currentUser={currentUser}
        initialMode={qrSyncInitialMode}
        onSyncProfile={(profile) => {
          onUpdateProfile(profile);
          setIsQrSyncOpen(false);
        }}
      />
    </div>
  );
};
