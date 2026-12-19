import type { UserPreferences } from '../utils/userPreferencesStore';

export type UserStatus = 'online' | 'busy' | 'at_gate' | 'away';

export interface ChatUser {
  id: string;
  name: string;
  role: string;
  station: string;
  status: UserStatus;
  color: string;
  avatar?: string;
  joinedAt: number;
  lastActive: number;
  hasJoined?: boolean;
  shift?: string;
  preferences?: UserPreferences;
}

export type StandardChannelId = 'aocc-general' | 'gate-stand-coordination' | 'inbound-turnaround' | 'emergency-priority';
export type ChatChannelId = StandardChannelId | (string & {});

export interface ChatChannel {
  id: ChatChannelId;
  name: string;
  description: string;
  icon: string;
  isUrgent?: boolean;
  isPrivate?: boolean;
  shift?: string;
  dmUser?: ChatUser;
}

export interface ChatMessage {
  id: string;
  channel: ChatChannelId;
  userId: string;
  userName: string;
  userRole: string;
  userStation: string;
  userColor: string;
  userStatus: UserStatus;
  userShift?: string;
  text: string;
  urgent?: boolean;
  flightTag?: string;
  standTag?: string;
  gateTag?: string;
  timestamp: number;
  isPinned?: boolean;
  isSystem?: boolean;
  isPrivate?: boolean;
  recipientId?: string;
  recipientName?: string;
  recipientRole?: string;
  recipientStation?: string;
  replyTo?: {
    id: string;
    userName: string;
    text: string;
  };
  editedAt?: number;
  isDeleted?: boolean;
  clientMessageId?: string;
  deliveryStatus?: 'pending' | 'sent' | 'failed';
  failed?: boolean;
  pending?: boolean;
}

export interface DirectMessageInfo {
  channelId: string;
  user: ChatUser;
  lastMessage?: string;
  lastTimestamp?: number;
  unreadCount?: number;
}

export interface ChatState {
  users: ChatUser[];
  messages: ChatMessage[];
  currentChannel: ChatChannelId;
  currentUser: ChatUser | null;
  isConnected: boolean;
  typingUsers: { [channel: string]: string[] };
}

export type BannerMode = 'INFO' | 'WEATHER_ALERT' | 'RUNWAY_OPS' | 'SECURITY' | 'CRITICAL';

export interface DxbAoccBroadcastPayload {
  id: string;
  text: string;
  mode: BannerMode;
  marquee: boolean;
  active: boolean;
  updatedAt: number;
  updatedBy: string;
  syncedAt: number;
  syncCycle: number;
}

export interface AodbStreamSyncPayload {
  success: boolean;
  syncedAt: number;
  nextSyncInSeconds: number;
  syncCycle: number;
  aoccBroadcast: DxbAoccBroadcastPayload;
  flights?: any[];
  flightsCount?: number;
  serverTime: number;
  aodbStatus?: 'ONLINE' | 'ACTIVE' | 'STREAMING';
}
