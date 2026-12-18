import React, { useState, useRef, useEffect } from 'react';
import { ChatChannelId, ChatMessage, ChatUser, UserStatus, DirectMessageInfo } from '../types/chat';
import { CHAT_CHANNELS } from '../utils/useChatSocket';
import { WhosOnlinePanel } from './WhosOnlinePanel';
import { OperatorJoinGate } from './OperatorJoinGate';
import { OperatorQrSyncModal } from './OperatorQrSyncModal';
import { OperatorProfileModal } from './OperatorProfileModal';
import { OPERATIONAL_SHIFTS, normalizeOperationalShift } from '../utils/shiftDirectory';
import { useDXBTheme } from '../utils/themeSystem';
import {
  MessageSquare,
  X,
  Send,
  Radio,
  Users,
  Maximize2,
  Flame,
  LogOut,
  MoveDiagonal,
  Minimize2,
  QrCode,
  Plane,
  MapPin,
  Building2,
  Tag,
  Plus,
  Lock,
  UserCircle2,
} from 'lucide-react';

interface ChatDrawerProps {
  isOpen: boolean;
  onToggle: () => void;
  onOpenFullTab: () => void;
  users: ChatUser[];
  messages: ChatMessage[];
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
  unreadCount: number;
  onClearUnread: () => void;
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
  onStatusChange: (status: UserStatus) => void;
  startPrivateChat?: (user: ChatUser) => void;
  closePrivateChat?: (channelId: string) => void;
  activeDmUser?: ChatUser | null;
  directMessages?: DirectMessageInfo[];
  onSendBuzz?: (recipientId?: string, recipientName?: string) => void;
}

const STORAGE_SIZE_KEY = 'dxb_aocc_chat_drawer_size_v3';
const DEFAULT_SIZE = { width: 440, height: 560 };

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  isOpen,
  onToggle,
  onOpenFullTab,
  users,
  messages,
  currentChannel,
  onSelectChannel,
  currentUser,
  hasJoined,
  onJoin,
  onLogout,
  unreadCount,
  onClearUnread,
  onSendMessage,
  onStatusChange,
  startPrivateChat,
  closePrivateChat,
  activeDmUser,
  directMessages = [],
  onSendBuzz,
}) => {
  useDXBTheme();
  const [inputText, setInputText] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<'messages' | 'online'>('messages');
  const [isUrgent, setIsUrgent] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [flightTag, setFlightTag] = useState('');
  const [standTag, setStandTag] = useState('');
  const [gateTag, setGateTag] = useState('');
  const [showTagInputs, setShowTagInputs] = useState(false);
  const [profileUser, setProfileUser] = useState<ChatUser | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Screen width detection for mobile handling
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    return typeof window !== 'undefined' ? window.innerWidth < 640 : false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 640);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Desktop Resize State
  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SIZE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.width && parsed?.height) {
          return {
            width: Math.max(340, Math.min(parsed.width, window.innerWidth - 32)),
            height: Math.max(420, Math.min(parsed.height, window.innerHeight - 32)),
          };
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_SIZE;
  });

  const [isResizing, setIsResizing] = useState(false);
  const resizeStartRef = useRef<{
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    type: 'corner' | 'top' | 'left';
  } | null>(null);

  const lastMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    if (isOpen) {
      onClearUnread();
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, lastMessageId, onClearUnread]);

  // Handle Resizing by Holding / Dragging (Desktop)
  const handleStartResize = (
    e: React.PointerEvent,
    type: 'corner' | 'top' | 'left'
  ) => {
    if (isMobile) return;
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
    resizeStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startWidth: size.width,
      startHeight: size.height,
      type,
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!resizeStartRef.current) return;
      const { startX, startY, startWidth, startHeight, type: dragType } = resizeStartRef.current;

      const deltaX = startX - moveEvent.clientX; // Dragging left increases width
      const deltaY = startY - moveEvent.clientY; // Dragging up increases height

      let newWidth = startWidth;
      let newHeight = startHeight;

      if (dragType === 'corner' || dragType === 'left') {
        newWidth = Math.max(340, Math.min(startWidth + deltaX, window.innerWidth - 32, 950));
      }
      if (dragType === 'corner' || dragType === 'top') {
        newHeight = Math.max(420, Math.min(startHeight + deltaY, window.innerHeight - 32, 900));
      }

      setSize({ width: newWidth, height: newHeight });
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      resizeStartRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);

      setSize((current) => {
        try {
          localStorage.setItem(STORAGE_SIZE_KEY, JSON.stringify(current));
        } catch {}
        return current;
      });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  const isDm = currentChannel.startsWith('dm:');
  const targetDmUser = isDm
    ? activeDmUser || (directMessages?.find((d) => d.channelId === currentChannel)?.user) || users.find((u) => currentChannel.includes(u.id)) || null
    : null;

  const currentChannelObj = isDm
    ? {
        id: currentChannel,
        name: targetDmUser?.name ? `Direct: ${targetDmUser.name}` : 'Private Chat',
        description: targetDmUser
          ? `1-on-1 private chat with ${targetDmUser.name} (${targetDmUser.role})`
          : '1-on-1 private chat',
        icon: 'Lock',
        isUrgent: false,
        isPrivate: true,
      }
    : (() => {
        const shiftChannel = OPERATIONAL_SHIFTS.find((s) => s.channelId === currentChannel);
        if (shiftChannel) {
          return {
            id: shiftChannel.channelId,
            name: `Shift ${shiftChannel.id}`,
            description: shiftChannel.description,
            icon: 'Radio',
            isUrgent: false,
            isPrivate: false,
          };
        }
        return CHAT_CHANNELS.find((c) => c.id === currentChannel) || CHAT_CHANNELS[0];
      })();

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    onSendMessage(inputText, {
      urgent: isUrgent,
      flightTag: flightTag.trim() || undefined,
      standTag: standTag.trim() || undefined,
      gateTag: gateTag.trim() || undefined,
      isPrivate: isDm,
      recipientId: targetDmUser?.id,
      recipientName: targetDmUser?.name,
    });
    setInputText('');
    setIsUrgent(false);
    setFlightTag('');
    setStandTag('');
    setGateTag('');
    setShowTagInputs(false);
  };

  // Quick preset toggles
  const isLarge = size.width >= 600;
  const togglePresetSize = () => {
    if (size.width < 500) {
      const newSize = { width: 620, height: 680 };
      setSize(newSize);
      try {
        localStorage.setItem(STORAGE_SIZE_KEY, JSON.stringify(newSize));
      } catch {}
    } else {
      const newSize = DEFAULT_SIZE;
      setSize(newSize);
      try {
        localStorage.setItem(STORAGE_SIZE_KEY, JSON.stringify(newSize));
      } catch {}
    }
  };

  if (!isOpen) {
    return null;
  }

  return (
    <>
      {/* Mobile Backdrop Click-to-Close */}
      <div
        onClick={onToggle}
        className="sm:hidden fixed inset-0 bg-[var(--theme-overlay)] backdrop-blur-xs z-[55] animate-in fade-in duration-150"
      />

      <div className="fixed inset-x-2 bottom-2 sm:inset-x-auto sm:bottom-4 sm:right-4 z-[60] select-none">
        {/* Expanded Quick Drawer */}
        <div
          style={{
            width: isMobile ? 'calc(100vw - 1rem)' : `${size.width}px`,
            height: isMobile ? 'calc(100dvh - 4rem)' : `${size.height}px`,
            maxWidth: isMobile ? 'calc(100vw - 1rem)' : 'calc(100vw - 2rem)',
            maxHeight: isMobile ? 'calc(100dvh - 4rem)' : 'calc(100vh - 2rem)',
          }}
          className={`bg-[var(--theme-bg)] border border-[var(--theme-border)]/90 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-3 duration-200 relative ${
            isResizing ? 'ring-2 ring-amber-500/50 select-none' : ''
          }`}
        >
            {/* ================================================================= */}
            {/* TOP-LEFT CORNER & EDGE DRAG RESIZE HANDLES (DESKTOP)             */}
            {/* ================================================================= */}
            {!isMobile && (
              <>
                <div
                  onPointerDown={(e) => handleStartResize(e, 'corner')}
                  className="absolute top-0 left-0 w-6 h-6 cursor-nwse-resize z-50 flex items-center justify-center text-[var(--theme-text-secondary)] hover:text-amber-400 bg-[var(--theme-card)]/80 hover:bg-amber-500/20 rounded-br-lg border-b border-r border-[var(--theme-border)]/80 transition-colors group"
                  title="Hold and drag to resize chat box (Width & Height)"
                >
                  <MoveDiagonal className="w-3 h-3 group-hover:scale-125 transition-transform" />
                </div>

                <div
                  onPointerDown={(e) => handleStartResize(e, 'top')}
                  className="absolute top-0 left-6 right-0 h-2 cursor-ns-resize z-40 hover:bg-amber-500/30 transition-colors"
                  title="Drag to resize height"
                />

                <div
                  onPointerDown={(e) => handleStartResize(e, 'left')}
                  className="absolute top-6 left-0 bottom-0 w-2 cursor-ew-resize z-40 hover:bg-amber-500/30 transition-colors"
                  title="Drag to resize width"
                />
              </>
            )}

            {/* Header */}
            <div className="pl-3 sm:pl-7 pr-2.5 py-2.5 bg-[var(--theme-card)] border-b border-[var(--theme-border)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-md bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-[var(--theme-text)] font-sans flex items-center gap-1 truncate">
                    <span className="truncate">Chat</span>
                    <span className="text-[10px] text-emerald-400 font-mono shrink-0">
                      ({users.length})
                    </span>
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* QR Sync Button (Accessible on Mobile & Desktop) */}
                <button
                  type="button"
                  onClick={() => setIsQrModalOpen(true)}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-bold text-emerald-500 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 rounded-lg transition-colors cursor-pointer"
                  title="Mobile QR / 6-Digit PIN Sync"
                >
                  <QrCode className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="hidden sm:inline text-[10px]">QR Sync</span>
                </button>

                {/* Profile & Outlook Details */}
                {hasJoined && currentUser && (
                  <button
                    type="button"
                    onClick={() => setProfileUser(currentUser)}
                    className="p-1.5 text-[var(--theme-text-secondary)] hover:text-sky-400 rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
                    title="View My Profile & Outlook Details"
                  >
                    <UserCircle2 className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Preset Toggle (Desktop Only) */}
                {!isMobile && (
                  <button
                    type="button"
                    onClick={togglePresetSize}
                    className="p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
                    title={isLarge ? 'Switch to Compact View' : 'Expand Size Preset (620x680)'}
                  >
                    {isLarge ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                )}

                {/* Log Out */}
                {hasJoined && onLogout && (
                  <button
                    onClick={onLogout}
                    className="p-1.5 text-[var(--theme-text-secondary)] hover:text-rose-400 rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
                    title="Sign Out from Chat"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Open Full Tab (Desktop / Tablet Only) */}
                <button
                  onClick={onOpenFullTab}
                  className="hidden sm:flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-bold text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] rounded-lg transition-colors cursor-pointer shrink-0"
                  title="Open Full Screen Chat Tab"
                >
                  <Maximize2 className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Full Tab</span>
                </button>

                {/* Prominent Close Button (Guaranteed Accessible on Mobile) */}
                <button
                  onClick={onToggle}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-rose-600 border border-[var(--theme-border)] hover:border-rose-500 text-[var(--theme-text-secondary)] hover:text-[var(--theme-on-accent)] transition-all flex items-center justify-center shrink-0 cursor-pointer shadow-sm"
                  title="Close Chat Drawer"
                  aria-label="Close Chat Drawer"
                >
                  <X className="w-4 h-4 font-bold" />
                </button>
              </div>
            </div>

            {/* Subtabs & Channel Switcher */}
            <div className="px-3 py-1.5 bg-[var(--theme-card)]/60 border-b border-[var(--theme-border)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setActiveSubTab('messages')}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold transition-colors ${
                    activeSubTab === 'messages'
                      ? 'bg-amber-500 text-[var(--theme-on-warning)]'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  Chat
                </button>
                <button
                  onClick={() => setActiveSubTab('online')}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold transition-colors flex items-center gap-1 ${
                    activeSubTab === 'online'
                      ? 'bg-emerald-500 text-[var(--theme-on-warning)]'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  <Users className="w-3 h-3" />
                  <span>Online ({users.length})</span>
                </button>
              </div>

              {activeSubTab === 'messages' && (
                <div className="flex items-center gap-1">
                  <select
                    value={currentChannel}
                    onChange={(e) => onSelectChannel(e.target.value as ChatChannelId)}
                    className="bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-1.5 py-0.5 text-[10px] text-amber-300 font-mono focus:outline-none max-w-[130px] sm:max-w-[170px] truncate"
                  >
                    <optgroup label="Shift Teams">
                      {OPERATIONAL_SHIFTS.map((sh) => (
                        <option key={sh.channelId} value={sh.channelId}>
                          {sh.id} Team Chat
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Operational Channels">
                      {CHAT_CHANNELS.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.name}
                        </option>
                      ))}
                    </optgroup>
                    {directMessages && directMessages.length > 0 && (
                      <optgroup label="Direct Messages">
                        {directMessages.map((dm) => (
                          <option key={dm.channelId} value={dm.channelId}>
                            🔒 {dm.user.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {isDm && !directMessages?.some((d) => d.channelId === currentChannel) && (
                      <optgroup label="Active Private Chat">
                        <option value={currentChannel}>
                          🔒 {targetDmUser?.name || 'Private Chat'}
                        </option>
                      </optgroup>
                    )}
                  </select>
                  {isDm && (
                    <button
                      type="button"
                      onClick={() => onSelectChannel('aocc-general')}
                      className="px-1.5 py-0.5 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[9px] font-mono text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] shrink-0"
                      title="Return to #General channel"
                    >
                      #Gen
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Content Body */}
            <div className="flex-1 overflow-hidden flex flex-col min-h-0 bg-[var(--theme-bg)]">
              {!hasJoined ? (
                <div className="flex-1 p-2 overflow-y-auto flex items-center justify-center">
                  <OperatorJoinGate
                    onJoin={onJoin}
                    initialProfile={currentUser}
                    onlineCount={users.length}
                    compact={true}
                  />
                </div>
              ) : activeSubTab === 'online' ? (
                <div className="flex-1 p-2 overflow-hidden">
                  <WhosOnlinePanel
                    users={users}
                    currentUser={currentUser}
                    onStatusChange={onStatusChange}
                    onShowProfile={(user) => setProfileUser(user)}
                    onStartPrivateChat={(user) => {
                      if (startPrivateChat) {
                        startPrivateChat(user);
                        setActiveSubTab('messages');
                      }
                    }}
                  />
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5 divide-y divide-[var(--theme-border)]">
                  {isDm && (
                    <div className="p-2 mb-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-center animate-in fade-in">
                      <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-amber-300">
                        <Lock className="w-3 h-3 text-amber-400" />
                        <span>Private 1-on-1 Chat with {targetDmUser?.name || 'Operator'}</span>
                      </div>
                      <p className="text-[10px] text-[var(--theme-text-secondary)]">
                        {targetDmUser?.role || 'AOCC'} · {targetDmUser?.station || 'DXB'}
                      </p>
                    </div>
                  )}
                  {(() => {
                    const displayMessages = messages.filter((m) => !m.isSystem && m.userName !== 'AOCC System');
                    if (displayMessages.length === 0) {
                      return (
                        <div className="h-full flex flex-col items-center justify-center text-center text-[var(--theme-text-secondary)] text-xs font-mono py-8">
                          {isDm ? (
                            <>
                              <Lock className="w-6 h-6 text-amber-400/50 mb-1" />
                              <div className="text-[var(--theme-text-secondary)] font-bold">Private chat with {targetDmUser?.name || 'Operator'}</div>
                              <div className="text-[10px] text-[var(--theme-text-secondary)]">Send direct operational messages below.</div>
                            </>
                          ) : (
                            <span>No messages in #{currentChannelObj.name}</span>
                          )}
                        </div>
                      );
                    }
                    return displayMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`p-2 rounded-lg text-xs flex flex-col gap-1 ${
                          m.urgent ? 'bg-rose-500/10 border border-rose-500/40' : 'bg-[var(--theme-card)]/60'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] text-[var(--theme-text-secondary)] font-mono">
                          <div className="flex items-center gap-1 font-bold text-[var(--theme-text)] truncate">
                            <span style={{ color: m.userColor || '#38bdf8' }}>●</span>
                            <span>{m.userName}</span>
                            <span className="text-[var(--theme-text-secondary)] font-normal">({m.userStation})</span>
                          </div>
                          <span className="shrink-0">
                            {new Date(m.timestamp).toLocaleTimeString('en-GB', {
                              timeZone: 'Asia/Dubai',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div className="text-[var(--theme-text)] pl-2.5 text-[11px] sm:text-xs">{m.text}</div>

                        {/* Operational Flight / Stand / Gate Tags */}
                        {(m.flightTag || m.standTag || m.gateTag) && (
                          <div className="flex items-center gap-1.5 flex-wrap pl-2.5 pt-1 text-[10px] font-mono">
                            {m.flightTag && (
                              <span className="px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 flex items-center gap-1">
                                ✈ Flight: {m.flightTag}
                              </span>
                            )}
                            {m.standTag && (
                              <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                                📍 Stand: {m.standTag}
                              </span>
                            )}
                            {m.gateTag && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                                🚪 Gate: {m.gateTag}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ));
                  })()}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Footer Composer with Tag Options */}
            {hasJoined && activeSubTab === 'messages' && (
              <form
                onSubmit={handleSend}
                className="p-2 border-t border-[var(--theme-border)] bg-[var(--theme-card)] flex flex-col gap-1.5 shrink-0"
              >
                {/* Active Tag Badges or Tag Options Bar */}
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                  <div className="flex items-center gap-1 flex-wrap">
                    {flightTag && (
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40 flex items-center gap-1">
                        ✈ {flightTag}
                        <button type="button" onClick={() => setFlightTag('')} className="hover:text-[var(--theme-text)] font-bold ml-0.5">×</button>
                      </span>
                    )}
                    {standTag && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1">
                        📍 Stand {standTag}
                        <button type="button" onClick={() => setStandTag('')} className="hover:text-[var(--theme-text)] font-bold ml-0.5">×</button>
                      </span>
                    )}
                    {gateTag && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1">
                        🚪 Gate {gateTag}
                        <button type="button" onClick={() => setGateTag('')} className="hover:text-[var(--theme-text)] font-bold ml-0.5">×</button>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowTagInputs(!showTagInputs)}
                    className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-amber-400 hover:bg-[var(--theme-card-secondary)] transition-colors flex items-center gap-1 ml-auto shrink-0 font-bold"
                  >
                    <Tag className="w-3 h-3 text-amber-400" />
                    <span>{showTagInputs ? 'Hide Tags' : '+ Add Tags'}</span>
                  </button>
                </div>

                {/* Inline Tag Input Fields */}
                {showTagInputs && (
                  <div className="grid grid-cols-3 gap-1 bg-[var(--theme-bg)] p-1.5 rounded-lg border border-[var(--theme-border)] animate-in fade-in duration-150">
                    <input
                      type="text"
                      value={flightTag}
                      onChange={(e) => setFlightTag(e.target.value.toUpperCase())}
                      placeholder="✈ Flight # (e.g. EK761)"
                      className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded px-2 py-1 text-[10px] text-sky-400 placeholder-[var(--theme-text-secondary)]/60 font-mono focus:outline-none focus:border-sky-500"
                    />
                    <input
                      type="text"
                      value={standTag}
                      onChange={(e) => setStandTag(e.target.value.toUpperCase())}
                      placeholder="📍 Stand # (e.g. A05)"
                      className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded px-2 py-1 text-[10px] text-amber-400 placeholder-[var(--theme-text-secondary)]/60 font-mono focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="text"
                      value={gateTag}
                      onChange={(e) => setGateTag(e.target.value.toUpperCase())}
                      placeholder="🚪 Gate # (e.g. C3)"
                      className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded px-2 py-1 text-[10px] text-emerald-400 placeholder-[var(--theme-text-secondary)]/60 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                {/* Composer Input Bar */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsUrgent(!isUrgent)}
                    className={`p-1.5 rounded text-xs font-bold transition-colors ${
                      isUrgent ? 'bg-rose-500 text-[var(--theme-on-accent)]' : 'text-[var(--theme-text-secondary)] hover:text-rose-400'
                    }`}
                    title="Toggle Urgent Broadcast"
                  >
                    <Flame className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder={isDm ? `Private message to @${targetDmUser?.name || 'operator'}...` : `Message #${currentChannelObj.name}...`}
                    className="flex-1 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (onSendBuzz) {
                        onSendBuzz(targetDmUser?.id, targetDmUser?.name);
                      }
                    }}
                    className="px-2 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-400 text-[11px] font-mono font-bold transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-sm active:scale-95"
                    title="Buzz / Poke chat peer for attention"
                  >
                    <span>⚡ Buzz</span>
                  </button>
                  <button
                    type="submit"
                    disabled={!inputText.trim()}
                    className="p-1.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[var(--theme-on-warning)] font-bold transition-colors shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* Footer resize hint bar (Desktop Only) */}
            {!isMobile && (
              <div className="px-3 py-1 bg-[var(--theme-bg)]/80 border-t border-[var(--theme-border)]/60 flex items-center justify-between text-[10px] text-[var(--theme-text-secondary)] font-mono">
                <span className="flex items-center gap-1">
                  <MoveDiagonal className="w-2.5 h-2.5 text-amber-400" />
                  Hold & drag top-left corner to resize
                </span>
                <span>
                  {size.width} × {size.height}px
                </span>
              </div>
            )}
          </div>
      </div>

      {/* Operator QR Sync Modal */}
      <OperatorQrSyncModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        currentUser={currentUser}
        onSyncProfile={(prof) => onJoin(prof)}
        initialMode="scan"
      />

      {/* Operator Profile & Microsoft Outlook Modal */}
      <OperatorProfileModal
        user={profileUser}
        currentUser={currentUser}
        onClose={() => setProfileUser(null)}
      />
    </>
  );
};
