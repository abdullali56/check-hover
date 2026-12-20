import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  ChatChannel,
  ChatChannelId,
  ChatMessage,
  ChatUser,
  UserStatus,
  DirectMessageInfo,
  DxbAoccBroadcastPayload,
  BannerMode,
} from '../types/chat';
import { updateLocalDirectories } from './rolesAndStations';
import { playChatNotificationSound, playBuzzAttentionSound } from './soundUtils';
import { StandGateStore } from './standGateStore';
import { updateGlobalFlightStandGate } from './liveFlightsStore';
import { UserPreferencesStore, useUserPreferences } from './userPreferencesStore';
import { FlightRoutingService } from '../services/FlightRoutingService';
import { ECCOperationsService } from '../services/eccOperationsService';
import { IttBusMovementStore } from './ittBusMovementStore';
import { IttBusTripStore } from './ittBusTripStore';

export function getDmChannelId(id1: string, id2: string): string {
  const sorted = [id1, id2].sort();
  return `dm:${sorted[0]}--${sorted[1]}`;
}

export const CHAT_CHANNELS: ChatChannel[] = [
  {
    id: 'aocc-general',
    name: 'AOCC Central Feed',
    description: 'Main DXB operations, shift broadcasts & general handover',
    icon: 'Radio',
  },
  {
    id: 'gate-stand-coordination',
    name: 'Gate & Stand Ops',
    description: 'Stand allocation, remote parking & gate coordination',
    icon: 'MapPin',
  },
  {
    id: 'inbound-turnaround',
    name: 'Inbound & Ramp Flow',
    description: 'Baggage reclaim belts, ground handling & turnaround times',
    icon: 'PlaneLanding',
  },
  {
    id: 'emergency-priority',
    name: 'Urgent & Cutoffs',
    description: 'Critical gate closures, final call pax & operational escalations',
    icon: 'AlertTriangle',
    isUrgent: true,
  },
];

export const OPERATIONAL_ROLES = [
  'AOCC Duty Manager',
  'Stand Allocation Controller',
  'Gate Operations Supervisor',
  'Turnaround & Ramp Lead',
  'Baggage Flow Specialist',
  'Airfield Movement Controller',
  'Passenger Service Dispatcher',
];

export const DUTY_STATIONS = [
  'AOCC Central Pod 1',
  'Apron Tower South',
  'Terminal 3 Concourse A',
  'Terminal 3 Concourse B',
  'Terminal 3 Concourse C',
  'Terminal 1 Operations',
  'Terminal 2 Command',
  'Ramp West Stand Ops',
];

const LOCAL_STORAGE_USER_KEY = 'dxb_aocc_chat_user_profile_v2';
const LOCAL_STORAGE_CLIENT_ID_KEY = 'dxb_aocc_client_id';
const LOCAL_STORAGE_OPERATOR_IDS_KEY = 'dxb_local_operator_ids_v1';

function getOrCreateClientId(): string {
  try {
    let cid = localStorage.getItem(LOCAL_STORAGE_CLIENT_ID_KEY);
    if (!cid) {
      cid = `op-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      localStorage.setItem(LOCAL_STORAGE_CLIENT_ID_KEY, cid);
    }
    return cid;
  } catch {
    return `op-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  }
}

function resolveUserIdForOperatorName(name: string): string {
  const cleanName = (name || '').trim().toLowerCase();
  if (!cleanName) return getOrCreateClientId();
  try {
    const rawMap = localStorage.getItem(LOCAL_STORAGE_OPERATOR_IDS_KEY);
    const idMap: Record<string, string> = rawMap ? JSON.parse(rawMap) : {};
    if (idMap[cleanName]) {
      localStorage.setItem(LOCAL_STORAGE_CLIENT_ID_KEY, idMap[cleanName]);
      return idMap[cleanName];
    }
    const slug = cleanName.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'user';
    const newId = `op-${slug}-${Math.random().toString(36).substring(2, 7)}`;
    idMap[cleanName] = newId;
    localStorage.setItem(LOCAL_STORAGE_OPERATOR_IDS_KEY, JSON.stringify(idMap));
    localStorage.setItem(LOCAL_STORAGE_CLIENT_ID_KEY, newId);
    return newId;
  } catch {
    return getOrCreateClientId();
  }
}

function stripUserPreferences(user: ChatUser): Omit<ChatUser, 'preferences'> {
  const { preferences: _ignoredPrefs, ...wireUser } = user;
  return wireUser;
}

function stripSharedTheme(settings: Record<string, any> | null | undefined): Record<string, any> | undefined {
  if (!settings || typeof settings !== 'object') return undefined;
  const { theme: _ignoredTheme, ...rest } = settings;
  return rest;
}

export function reconcileIncomingChatMessage(prev: ChatMessage[], payload: ChatMessage): ChatMessage[] {
  if (!payload || !payload.id) return prev;
  const existingByIdx = prev.findIndex((m) => m.id === payload.id);
  if (existingByIdx >= 0) {
    const next = [...prev];
    next[existingByIdx] = { ...next[existingByIdx], ...payload, deliveryStatus: 'sent', failed: false, pending: false };
    return next;
  }
  if (payload.clientMessageId) {
    const pendingIdx = prev.findIndex(
      (m) => m.clientMessageId === payload.clientMessageId && (m.deliveryStatus === 'pending' || m.pending)
    );
    if (pendingIdx >= 0) {
      const next = [...prev];
      next[pendingIdx] = { ...payload, clientMessageId: payload.clientMessageId, deliveryStatus: 'sent', failed: false, pending: false };
      return next;
    }
    if (prev.some((m) => m.clientMessageId === payload.clientMessageId)) {
      return prev;
    }
  }
  return [...prev, { ...payload, deliveryStatus: payload.deliveryStatus || 'sent', failed: false, pending: false }];
}

export function applyChatAck(prev: ChatMessage[], payload: any, currentUserId: string): ChatMessage[] {
  if (!payload?.clientMessageId) return prev;
  const cmi = payload.clientMessageId;
  const optimisticId = `${currentUserId}:${cmi}`;
  const idx = prev.findIndex((m) => m.clientMessageId === cmi || m.id === optimisticId);
  if (payload.ok) {
    const canonicalId = payload.messageId || payload.message?.id || (idx >= 0 ? prev[idx].id : optimisticId);
    if (idx >= 0) {
      const next = [...prev];
      next[idx] = {
        ...next[idx],
        ...(payload.message || {}),
        id: canonicalId,
        clientMessageId: cmi,
        deliveryStatus: 'sent',
        failed: false,
        pending: false,
      };
      return next;
    }
    const msg = payload.message;
    if (msg && !prev.some((m) => m.id === msg.id)) {
      return [...prev, { ...msg, clientMessageId: cmi, deliveryStatus: 'sent', failed: false, pending: false }];
    }
    return prev;
  }
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = { ...next[idx], deliveryStatus: 'failed', failed: true, pending: false };
    return next;
  }
  return prev;
}

export function useChatSocket() {
  const [users, setUsers] = useState<ChatUser[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [currentChannel, setCurrentChannel] = useState<ChatChannelId>('aocc-general');
  const [activeDms, setActiveDms] = useState<Record<string, ChatUser>>(() => {
    try {
      const saved = localStorage.getItem('dxb_active_dms_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {};
  });
  const [currentUser, setCurrentUser] = useState<ChatUser>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_USER_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.name?.trim() && parsed.hasJoined !== false) {
          return { ...parsed, hasJoined: true };
        }
      }
    } catch {
      // ignore
    }
    const persistentId = getOrCreateClientId();
    return {
      id: persistentId,
      name: '',
      role: 'SUPERVISOR',
      station: 'Terminal 3 Concourse A',
      status: 'online',
      color: '#10b981',
      joinedAt: Date.now(),
      lastActive: Date.now(),
      hasJoined: false,
    };
  });
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [typingUsers, setTypingUsers] = useState<{ [channel: string]: string[] }>({});
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [buzzAlert, setBuzzAlert] = useState<{ senderName: string; timestamp: number } | null>(null);
  const [latestIncomingMessage, setLatestIncomingMessage] = useState<{
    senderName: string;
    text: string;
    channel: string;
    timestamp: number;
  } | null>(null);

  // Authoritative DXB AOCC Broadcast & AODB 60-Second Stream State
  const [aoccBroadcast, setAoccBroadcast] = useState<DxbAoccBroadcastPayload | null>(null);
  const [aodbStreamSyncedAt, setAodbStreamSyncedAt] = useState<number>(Date.now());
  const [aodbSyncCycle, setAodbSyncCycle] = useState<number>(1);
  const [secondsUntilAodbSync, setSecondsUntilAodbSync] = useState<number>(60);
  const [aodbStreamFlights, setAodbStreamFlights] = useState<any[] | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<any>(null);
  const toastTimeoutRef = useRef<any>(null);
  const buzzTimeoutRef = useRef<any>(null);
  const currentUserRef = useRef<ChatUser | null>(currentUser);
  currentUserRef.current = currentUser;
  const sessionTokenRef = useRef<string | null>(null);

  // Stable Connect function (Never recreated on state changes to prevent reconnect loops)
  const connect = useCallback(() => {
    if (
      socketRef.current &&
      (socketRef.current.readyState === WebSocket.OPEN ||
        socketRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(wsUrl);
      socketRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
        IttBusMovementStore.setConnected(true);
        IttBusTripStore.setConnected(true);
        const persistentId = getOrCreateClientId();
        const profile = currentUserRef.current;

        if (profile?.hasJoined && profile?.name) {
          ws.send(
            JSON.stringify({
              type: 'user:join',
              payload: { ...stripUserPreferences(profile), id: persistentId, token: sessionTokenRef.current },
            })
          );
        } else {
          // Identify client ID to avoid duplicate anonymous slots
          ws.send(
            JSON.stringify({
              type: 'user:identify',
              payload: { id: persistentId, token: sessionTokenRef.current },
            })
          );
        }

        // Real-time synchronization check for server-authoritative flight routing & Action Plan
        ws.send(
          JSON.stringify({
            type: 'routing:request_sync',
            payload: { clientVersion: FlightRoutingService.getRoutingDataVersion() },
          })
        );
        ws.send(
          JSON.stringify({
            type: 'action_plan:request_sync',
            payload: { clientVersion: ECCOperationsService.getActionPlanVersion() },
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const { type, payload } = JSON.parse(event.data);

          switch (type) {
            case 'init': {
              if (Array.isArray(payload.users)) {
                // Deduplicate users by ID
                const uniqueMap = new Map<string, ChatUser>();
                payload.users.forEach((u: ChatUser) => {
                  if (u && u.id) uniqueMap.set(u.id, u);
                });
                setUsers(Array.from(uniqueMap.values()));
              }
              if (Array.isArray(payload.messages)) {
                setMessages(payload.messages);
              }
              if (payload.directories) {
                updateLocalDirectories(payload.directories.roles, payload.directories.stations);
              }
              if (payload.operationalSettings) {
                const sanitized = stripSharedTheme(payload.operationalSettings);
                if (sanitized) StandGateStore.updateOperationalSettings(sanitized, true);
              }
              if (payload.aoccBroadcast) {
                setAoccBroadcast(payload.aoccBroadcast);
                StandGateStore.applyServerAoccBroadcast(payload.aoccBroadcast);
              }
              if (payload.aodbStream) {
                if (payload.aodbStream.syncedAt) setAodbStreamSyncedAt(payload.aodbStream.syncedAt);
                if (payload.aodbStream.syncCycle) setAodbSyncCycle(payload.aodbStream.syncCycle);
                if (Array.isArray(payload.aodbStream.flights) && payload.aodbStream.flights.length > 0) {
                  setAodbStreamFlights(payload.aodbStream.flights);
                }
              }
              if (payload.routingSnapshot) {
                FlightRoutingService.applySnapshot(payload.routingSnapshot);
              }
              if (payload.actionPlanSnapshot && payload.actionPlanSnapshot.initialized) {
                ECCOperationsService.applyServerSnapshot(payload.actionPlanSnapshot);
              }
              if (payload.standGateMappings) {
                StandGateStore.applyServerMappings(payload.standGateMappings);
              }
              if (Array.isArray(payload.ittBusMovements)) {
                IttBusMovementStore.applySnapshot(payload.ittBusMovements, payload.ittBusSnapshotVersion);
              }
              if (Array.isArray(payload.ittBusTrips)) {
                IttBusTripStore.applySnapshot(payload.ittBusTrips, payload.ittBusTripsSnapshotVersion);
              }
              break;
            }

            case 'routing:snapshot':
            case 'routing:created':
            case 'routing:updated':
            case 'routing:activated':
            case 'routing:deactivated':
            case 'routing:deleted':
            case 'routing:restored':
            case 'routing:imported':
            case 'routing:version_changed': {
              if (payload) {
                FlightRoutingService.handleRoutingWebSocketEvent(payload);
              }
              break;
            }

            case 'action_plan:snapshot':
            case 'action_plan:updated':
            case 'action_plan:record_created':
            case 'action_plan:record_updated':
            case 'action_plan:cleared': {
              if (payload) {
                ECCOperationsService.handleWebSocketEvent(payload);
              }
              break;
            }

            case 'aodb:stream':
            case 'aocc:broadcast_sync': {
              if (payload) {
                if (payload.aoccBroadcast) {
                  setAoccBroadcast(payload.aoccBroadcast);
                  StandGateStore.applyServerAoccBroadcast(payload.aoccBroadcast);
                }
                if (payload.syncedAt) {
                  setAodbStreamSyncedAt(payload.syncedAt);
                }
                if (payload.syncCycle) {
                  setAodbSyncCycle(payload.syncCycle);
                }
                if (Array.isArray(payload.flights) && payload.flights.length > 0) {
                  setAodbStreamFlights(payload.flights);
                }
              }
              break;
            }

            case 'settings:update': {
              if (payload?.operationalSettings) {
                const sanitized = stripSharedTheme(payload.operationalSettings);
                if (sanitized) StandGateStore.updateOperationalSettings(sanitized, true);
              }
              break;
            }

            case 'stand_gate_mappings:update': {
              if (payload) {
                StandGateStore.applyServerMappings(payload);
              }
              break;
            }

            case 'itt_bus:movement_update': {
              if (payload) {
                if (Array.isArray(payload.movements)) {
                  IttBusMovementStore.applySnapshot(payload.movements, payload.snapshotVersion);
                } else if (payload.movement) {
                  IttBusMovementStore.applyUpdate([payload.movement]);
                }
                if (Array.isArray(payload.trips)) {
                  IttBusTripStore.applySnapshot(payload.trips, payload.collectionVersion ?? payload.ittBusTripsSnapshotVersion);
                } else if (payload.trip) {
                  IttBusTripStore.applyUpdate([payload.trip]);
                }
              }
              break;
            }

            case 'gate_change:update': {
              window.dispatchEvent(new Event('dxb:gate-change-ws'));
              break;
            }

            case 'flight:assigned': {
              if (payload?.flightNumber) {
                updateGlobalFlightStandGate(payload.flightNumber, payload.stand, payload.gate);
              }
              break;
            }

            case 'directories:update': {
              updateLocalDirectories(payload?.roles, payload?.stations);
              break;
            }

            case 'users:update': {
              if (Array.isArray(payload.users)) {
                const uniqueMap = new Map<string, ChatUser>();
                payload.users.forEach((u: ChatUser) => {
                  if (u && u.id) uniqueMap.set(u.id, u);
                });
                setUsers(Array.from(uniqueMap.values()));
              }
              break;
            }

            case 'user:joined': {
              if (payload.user && payload.user.hasJoined && payload.user.id) {
                setUsers((prev) => {
                  const uniqueMap = new Map<string, ChatUser>();
                  prev.forEach((u) => uniqueMap.set(u.id, u));
                  uniqueMap.set(payload.user.id, payload.user);
                  return Array.from(uniqueMap.values());
                });
              }
              break;
            }

            case 'user:left': {
              if (payload.userId) {
                setUsers((prev) => prev.filter((u) => u.id !== payload.userId));
              }
              break;
            }

            case 'user:profile_updated': {
              if (payload.user) {
                const { preferences: _ignoredPrefs, ...safeServerUser } = payload.user;
                setCurrentUser((prev) => ({
                  ...(prev || {}),
                  ...safeServerUser,
                }));
                if (safeServerUser.hasJoined) {
                  try {
                    localStorage.setItem(
                      LOCAL_STORAGE_USER_KEY,
                      JSON.stringify(safeServerUser)
                    );
                  } catch {
                    // ignore
                  }
                }
              }
              break;
            }

            case 'chat:message': {
              if (payload) {
                // If it's a private direct message, verify it's intended for us or from us
                if (payload.isPrivate) {
                  const me = currentUserRef.current;
                  const isSender = payload.userId === me?.id || (me?.name && payload.userName?.toLowerCase() === me.name.toLowerCase());
                  const isRecipient = payload.recipientId === me?.id || (me?.name && payload.recipientName?.toLowerCase() === me.name.toLowerCase());
                  if (!isSender && !isRecipient) {
                    break;
                  }
                }
                let shouldNotify = false;
                setMessages((prev) => {
                  const alreadyPresent = prev.some(
                    (m) => m.id === payload.id || (payload.clientMessageId && m.clientMessageId === payload.clientMessageId)
                  );
                  shouldNotify = !alreadyPresent;
                  return reconcileIncomingChatMessage(prev, payload);
                });
                // Increment unread if message not from current user and newly added
                if (shouldNotify && payload.userId !== currentUserRef.current?.id) {
                  setUnreadCount((c) => c + 1);
                  playChatNotificationSound();
                  setLatestIncomingMessage({
                    senderName: payload.userName || 'Operator',
                    text: payload.text,
                    channel: payload.channel,
                    timestamp: Date.now(),
                  });
                  clearTimeout(toastTimeoutRef.current);
                  toastTimeoutRef.current = setTimeout(() => {
                    setLatestIncomingMessage(null);
                  }, 6000);
                }
              }
              break;
            }

            case 'auth:session': {
              if (payload?.token) {
                sessionTokenRef.current = payload.token;
              }
              break;
            }
            case 'auth:error': {
              console.warn('[Chat] Auth error:', payload?.error);
              break;
            }
            case 'chat:ack': {
              if (payload?.clientMessageId) {
                setMessages((prev) => applyChatAck(prev, payload, currentUserRef.current?.id || ''));
              }
              break;
            }

            case 'chat:buzz': {
              if (payload) {
                playBuzzAttentionSound();
                setBuzzAlert({
                  senderName: payload.senderName || 'Operator',
                  timestamp: Date.now(),
                });
                clearTimeout(buzzTimeoutRef.current);
                buzzTimeoutRef.current = setTimeout(() => setBuzzAlert(null), 5000);
              }
              break;
            }

            case 'chat:message_pinned': {
              if (payload) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === payload.messageId
                      ? { ...m, isPinned: payload.isPinned }
                      : m
                  )
                );
              }
              break;
            }

            case 'chat:message_edited': {
              if (payload?.id) {
                setMessages((prev) =>
                  prev.map((m) => (m.id === payload.id ? { ...m, text: payload.text, editedAt: payload.editedAt } : m))
                );
              }
              break;
            }

            case 'chat:message_deleted': {
              if (payload?.messageId) {
                setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
              }
              break;
            }

            case 'user:typing': {
              if (payload && payload.userId !== currentUserRef.current?.id) {
                setTypingUsers((prev) => {
                  const ch = payload.channel || 'aocc-general';
                  const currentList = prev[ch] || [];
                  if (payload.isTyping) {
                    if (!currentList.includes(payload.userName)) {
                      return { ...prev, [ch]: [...currentList, payload.userName] };
                    }
                  } else {
                    return {
                      ...prev,
                      [ch]: currentList.filter((n) => n !== payload.userName),
                    };
                  }
                  return prev;
                });
              }
              break;
            }
          }
        } catch (err) {
          console.error('[ChatSocket] Message parse error:', err);
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        IttBusMovementStore.setConnected(false);
        IttBusTripStore.setConnected(false);
        socketRef.current = null;
        // Clean auto-reconnect without triggering state cascades
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = setTimeout(() => {
          connect();
        }, 3000);
      };

      ws.onerror = () => {
        // Handle websocket error gracefully and trigger reconnect on close
        setIsConnected(false);
        try {
          ws.close();
        } catch {
          // ignore
        }
      };
    } catch {
      // Connection init error handled gracefully
      setIsConnected(false);
    }
  }, []); // Depend on [] so connect is completely stable and never destroyed

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimeoutRef.current);
      clearTimeout(toastTimeoutRef.current);
      clearTimeout(buzzTimeoutRef.current);
      if (socketRef.current) {
        try {
          socketRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, [connect]);

  // Maintain smooth, synchronized AODB stream countdown without forcing global app re-renders every 1s
  useEffect(() => {
    const elapsed = Math.floor((Date.now() - aodbStreamSyncedAt) / 1000);
    const remaining = Math.max(0, 60 - (elapsed % 60));
    setSecondsUntilAodbSync(remaining);
  }, [aodbStreamSyncedAt]);

  // BroadcastChannel for instant 0ms latency cross-tab chat sync
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel('dxb_aocc_chat_bc');
    bc.onmessage = (event) => {
      const { type, payload } = event.data || {};
      if (type === 'chat:message' && payload?.id) {
        setMessages((prev) => reconcileIncomingChatMessage(prev, payload));
      }
    };
    return () => bc.close();
  }, []);

  // Automatic REST polling fallback when WebSocket is not connected
  useEffect(() => {
    if (isConnected) return;

    const pollChatState = async () => {
      try {
        const me = currentUserRef.current;
        const token = sessionTokenRef.current;
        const query = me?.id ? `?userId=${encodeURIComponent(me.id)}&userName=${encodeURIComponent(me.name || '')}${token ? `&token=${encodeURIComponent(token)}` : ''}` : '';
        const res = await fetch(`/api/chat/state${query}`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.users)) {
            const uniqueMap = new Map<string, ChatUser>();
            data.users.forEach((u: ChatUser) => {
              if (u && u.id) uniqueMap.set(u.id, u);
            });
            setUsers((prev) => {
              const incoming = Array.from(uniqueMap.values());
              if (
                prev.length === incoming.length &&
                prev.every((u, i) => u.id === incoming[i].id && u.status === incoming[i].status && u.name === incoming[i].name)
              ) {
                return prev;
              }
              return incoming;
            });
          }
                    if (Array.isArray(data.messages)) {
            setMessages((prev) => {
              let next = prev;
              for (const m of data.messages as ChatMessage[]) {
                next = reconcileIncomingChatMessage(next, m);
              }
              const merged = [...next].sort((a, b) => a.timestamp - b.timestamp);
              if (
                prev.length === merged.length &&
                prev.every((m, i) => m.id === merged[i].id && m.text === merged[i].text && m.isPinned === merged[i].isPinned && m.deliveryStatus === merged[i].deliveryStatus)
              ) {
                return prev;
              }
              return merged;
            });
          }
          let receivedBroadcast = false;
          if (data.aodbStream) {
            if (data.aodbStream.aoccBroadcast) {
              receivedBroadcast = true;
              setAoccBroadcast(data.aodbStream.aoccBroadcast);
              StandGateStore.applyServerAoccBroadcast(data.aodbStream.aoccBroadcast);
            }
            if (data.aodbStream.syncedAt) setAodbStreamSyncedAt(data.aodbStream.syncedAt);
            if (data.aodbStream.syncCycle) setAodbSyncCycle(data.aodbStream.syncCycle);
            if (Array.isArray(data.aodbStream.flights) && data.aodbStream.flights.length > 0) {
              setAodbStreamFlights(data.aodbStream.flights);
            }
          }
          if (data.routingSnapshot) {
            FlightRoutingService.applySnapshot(data.routingSnapshot);
          }
          if (data.actionPlanSnapshot && data.actionPlanSnapshot.initialized) {
            ECCOperationsService.applyServerSnapshot(data.actionPlanSnapshot);
          }
          if (data.standGateMappings) {
            StandGateStore.applyServerMappings(data.standGateMappings);
          }
          if (Array.isArray(data.ittBusMovements)) {
            IttBusMovementStore.applySnapshot(data.ittBusMovements, data.ittBusSnapshotVersion);
          }
          if (Array.isArray(data.ittBusTrips)) {
            IttBusTripStore.applySnapshot(data.ittBusTrips, data.ittBusTripsSnapshotVersion);
          }
          if (receivedBroadcast) return;
        }
      } catch {
        // ignore polling errors
      }

      // Fallback sync AOCC broadcast & AODB flights only if /api/chat/state lacked broadcast data
      try {
        const bRes = await fetch('/api/aocc/broadcast');
        if (bRes.ok) {
          const bData = await bRes.json();
          if (bData.success && bData.broadcast) {
            setAoccBroadcast(bData.broadcast);
            StandGateStore.applyServerAoccBroadcast(bData.broadcast);
            if (bData.aodbStream?.syncedAt) {
              setAodbStreamSyncedAt(bData.aodbStream.syncedAt);
            }
            if (bData.aodbStream?.syncCycle) {
              setAodbSyncCycle(bData.aodbStream.syncCycle);
            }
            if (Array.isArray(bData.aodbStream?.flights) && bData.aodbStream.flights.length > 0) {
              setAodbStreamFlights(bData.aodbStream.flights);
            }
          }
        }
      } catch {
        // ignore
      }
    };

    pollChatState();
    const interval = setInterval(pollChatState, 2000);
    return () => clearInterval(interval);
  }, [isConnected]);

  // Join chat / login with operator profile — loads ONLY this user's preferences & theme
  const joinChat = useCallback(
    (profile: {
      id?: string;
      name: string;
      role: string;
      station: string;
      status: UserStatus;
      color: string;
      shift?: string;
    }) => {
      const userId = profile.id?.trim() || resolveUserIdForOperatorName(profile.name);
      const userPrefs = UserPreferencesStore.setActiveUser(userId);
      const shift = String(profile.shift || currentUserRef.current?.shift || '').trim().toUpperCase() || undefined;
      const updated: ChatUser = {
        id: userId,
        name: profile.name.trim(),
        role: profile.role,
        station: profile.station,
        status: profile.status,
        color: profile.color,
        joinedAt: currentUserRef.current?.joinedAt || Date.now(),
        lastActive: Date.now(),
        hasJoined: true,
        shift,
        preferences: userPrefs,
      };

      setCurrentUser(updated);
      if (shift) {
        setCurrentChannel(`shift-${shift}`);
      }
      try {
        localStorage.setItem(LOCAL_STORAGE_USER_KEY, JSON.stringify(stripUserPreferences(updated)));
      } catch {
        // ignore
      }

      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(
                      JSON.stringify({
              type: 'user:join',
              payload: { ...stripUserPreferences(updated), token: sessionTokenRef.current },
            })
        );
      }
    },
    []
  );

  // Logout / Sign out from chat — switches active session back to guest without erasing operator's saved preferences
  const logout = useCallback(() => {
    try {
      localStorage.removeItem(LOCAL_STORAGE_USER_KEY);
      localStorage.removeItem('dxb_active_dms_v1');
    } catch {
      // ignore
    }

    const guestId = `guest-${Math.random().toString(36).substring(2, 7)}`;
    try {
      localStorage.setItem(LOCAL_STORAGE_CLIENT_ID_KEY, guestId);
    } catch {
      // ignore
    }
    const guestPrefs = UserPreferencesStore.setActiveUser(guestId);

    setActiveDms({});
    setCurrentChannel((prev) => (prev.startsWith('dm:') ? 'aocc-general' : prev));
    setCurrentUser((prev) => ({ ...prev, id: guestId, hasJoined: false, name: '', preferences: guestPrefs }));

    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(
        JSON.stringify({
          type: 'user:logout',
          payload: {},
        })
      );
    }
  }, []);

  // Automatically discover and track active DM conversations from message history
  const currentUserId = currentUser?.id;
  const currentUserName = currentUser?.name;

  useEffect(() => {
    if (!currentUserId) return;

    setActiveDms((prev) => {
      let hasChanges = false;
      const nextMap = { ...prev };

      for (const msg of messages) {
        if (msg.isPrivate && msg.channel && msg.channel.startsWith('dm:')) {
          const isFromMe = msg.userId === currentUserId || (currentUserName && msg.userName.toLowerCase() === currentUserName.toLowerCase());
          const otherId = isFromMe ? msg.recipientId : msg.userId;
          const otherName = isFromMe ? msg.recipientName : msg.userName;

          if (otherId && otherName && !nextMap[msg.channel]) {
            const liveUser = users.find((u) => u.id === otherId || (otherName && u.name.toLowerCase() === otherName.toLowerCase()));
            nextMap[msg.channel] = liveUser || {
              id: otherId,
              name: otherName,
              role: isFromMe ? (msg.recipientRole || 'Operations Controller') : msg.userRole,
              station: isFromMe ? (msg.recipientStation || 'DXB Terminal Control') : msg.userStation,
              status: isFromMe ? 'online' : msg.userStatus,
              color: isFromMe ? '#10b981' : msg.userColor,
              joinedAt: msg.timestamp,
              lastActive: msg.timestamp,
              hasJoined: true,
            };
            hasChanges = true;
          }
        }
      }

      if (hasChanges) {
        try {
          localStorage.setItem('dxb_active_dms_v1', JSON.stringify(nextMap));
        } catch {
          // ignore
        }
        return nextMap;
      }
      return prev;
    });
  }, [messages, currentUserId, currentUserName, users]);

  // Start a private 1-on-1 direct message with an operator
  const startPrivateChat = useCallback(
    (targetUser: ChatUser) => {
      let me = currentUserRef.current;
      if (!me?.id || !me.hasJoined) {
        const persistentId = getOrCreateClientId();
        const fallbackName = me?.name?.trim() || `Controller-${persistentId.slice(-4).toUpperCase()}`;
        const userPrefs = UserPreferencesStore.setActiveUser(persistentId);
        me = {
          id: persistentId,
          name: fallbackName,
          role: me?.role || 'AOCC Operations Controller',
          station: me?.station || 'DXB Central Command',
          status: 'online',
          color: me?.color || '#38bdf8',
          joinedAt: Date.now(),
          lastActive: Date.now(),
          hasJoined: true,
          shift: me?.shift,
          preferences: userPrefs,
        };
        setCurrentUser(me);
        try {
          localStorage.setItem(LOCAL_STORAGE_USER_KEY, JSON.stringify(stripUserPreferences(me)));
        } catch {
          // ignore
        }
        if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
          socketRef.current.send(
            JSON.stringify({
              type: 'user:join',
              payload: { ...stripUserPreferences(me), token: sessionTokenRef.current },
            })
          );
        }
      }

      if (targetUser.id === me.id) {
        return;
      }

      const channelId = getDmChannelId(me.id, targetUser.id);
      setActiveDms((prev) => {
        const next = { ...prev, [channelId]: targetUser };
        try {
          localStorage.setItem('dxb_active_dms_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      setCurrentChannel(channelId);
    },
    []
  );

  // Close an active private DM tab
  const closePrivateChat = useCallback(
    (channelId: string) => {
      setActiveDms((prev) => {
        const next = { ...prev };
        delete next[channelId];
        try {
          localStorage.setItem('dxb_active_dms_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      setCurrentChannel((curr) => (curr === channelId ? 'aocc-general' : curr));
    },
    []
  );

  // Active recipient user when in a DM channel
  const activeDmUser = useMemo(() => {
    if (!currentChannel.startsWith('dm:')) return null;
    if (activeDms[currentChannel]) return activeDms[currentChannel];
    const parts = currentChannel.replace('dm:', '').split('--');
    const meId = currentUser?.id;
    const otherId = parts.find((id) => id !== meId);
    if (otherId) {
      const match = users.find((u) => u.id === otherId);
      if (match) return match;
    }
    return null;
  }, [currentChannel, activeDms, currentUser?.id, users]);

  // List of active DMs with conversation info
  const directMessages = useMemo((): DirectMessageInfo[] => {
    return Object.entries(activeDms).map(([channelId, dmUser]) => {
      const liveUser = users.find((u) => u.id === dmUser.id || (dmUser.name && u.name.toLowerCase() === dmUser.name.toLowerCase())) || dmUser;
      const dmMessages = messages.filter((m) => m.channel === channelId);
      const lastMsg = dmMessages[dmMessages.length - 1];
      const unread = dmMessages.filter(
        (m) => m.userId !== currentUser?.id && currentChannel !== channelId
      ).length;

      return {
        channelId,
        user: liveUser,
        lastMessage: lastMsg?.text,
        lastTimestamp: lastMsg?.timestamp,
        unreadCount: unread,
      };
    });
  }, [activeDms, users, messages, currentUser?.id, currentChannel]);

  // Send message
  const sendMessage = useCallback(
    (
      text: string,
      options?: {
        urgent?: boolean;
        flightTag?: string;
        standTag?: string;
        gateTag?: string;
        channelOverride?: ChatChannelId;
        isPrivate?: boolean;
        recipientId?: string;
        recipientName?: string;
      }
    ) => {
      if (!text.trim()) return;

      const targetChannel = options?.channelOverride || currentChannel;
      const user = currentUserRef.current;
      const isDm = Boolean(options?.isPrivate || targetChannel.startsWith('dm:'));
      const targetDmUser = isDm ? (options?.recipientId ? users.find((u) => u.id === options.recipientId) || activeDms[targetChannel] : activeDms[targetChannel]) : null;

      const providedClientMessageId = (options as any)?.clientMessageId;
      const clientMessageId =
        typeof providedClientMessageId === 'string' && providedClientMessageId.trim()
          ? providedClientMessageId.trim()
          : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `cmsg-${Date.now()}-${Math.random().toString(36).substring(2, 10)}`;

      const payload = {
        channel: targetChannel,
        text: text.trim(),
        urgent: options?.urgent || false,
        flightTag: options?.flightTag,
        standTag: options?.standTag,
        gateTag: options?.gateTag,
        isPrivate: isDm,
        recipientId: options?.recipientId || targetDmUser?.id,
        recipientName: options?.recipientName || targetDmUser?.name,
        recipientRole: targetDmUser?.role,
        recipientStation: targetDmUser?.station,
        replyTo: (options as any)?.replyTo,
        clientMessageId,
        token: sessionTokenRef.current,
      };

      const persistentId = getOrCreateClientId();
      const senderId = user?.id || persistentId;
      const optimisticId = `${senderId}:${clientMessageId}`;
      const newMsg: ChatMessage = {
        id: optimisticId,
        clientMessageId,
        deliveryStatus: 'pending',
        pending: true,
        channel: targetChannel,
        userId: user?.id || persistentId,
        userName: user?.name || 'AOCC Duty Controller',
        userRole: user?.role || 'SUPERVISOR',
        userStation: user?.station || 'Terminal 3 Concourse A',
        userColor: user?.color || '#10b981',
        userStatus: user?.status || 'online',
        userShift: user?.shift,
        text: text.trim(),
        urgent: options?.urgent || false,
        flightTag: options?.flightTag,
        standTag: options?.standTag,
        gateTag: options?.gateTag,
        timestamp: Date.now(),
        isPrivate: isDm,
        recipientId: options?.recipientId || targetDmUser?.id,
        recipientName: options?.recipientName || targetDmUser?.name,
        recipientRole: targetDmUser?.role,
        recipientStation: targetDmUser?.station,
        replyTo: (options as any)?.replyTo,
      };

      // Immediate optimistic local update for 0ms latency
      setMessages((prev) => {
        if (prev.some((m) => m.id === newMsg.id)) return prev;
        return [...prev, newMsg];
      });

      // Broadcast to other open browser tabs/windows
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('dxb_aocc_chat_bc');
          bc.postMessage({ type: 'chat:message', payload: newMsg });
          bc.close();
        }
      } catch {
        // ignore
      }

      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        try {
          socketRef.current.send(JSON.stringify({ type: 'chat:send', payload }));
        } catch (e) {
          console.error('[Chat] WebSocket send error:', e);
          setMessages((prev) => {
            const idx = prev.findIndex((m) => m.clientMessageId === clientMessageId);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = { ...next[idx], deliveryStatus: 'failed', failed: true, pending: false };
              return next;
            }
            return prev;
          });
        }
      } else {
        // Fallback to REST API
        fetch('/api/chat/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            id: newMsg.id,
            userId: newMsg.userId,
            userName: newMsg.userName,
            userRole: newMsg.userRole,
            userStation: newMsg.userStation,
            userColor: newMsg.userColor,
            userStatus: newMsg.userStatus,
            clientMessageId,
            token: sessionTokenRef.current,
          }),
        })
          .then(async (res) => {
            if (!res.ok) throw new Error('http_error');
            const data = await res.json().catch(() => ({}));
            const serverMsg = data?.message;
            setMessages((prev) => {
              if (serverMsg) {
                return reconcileIncomingChatMessage(prev, serverMsg);
              }
              const idx = prev.findIndex((m) => m.clientMessageId === clientMessageId);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...next[idx], deliveryStatus: 'sent', failed: false, pending: false };
                return next;
              }
              return prev;
            });
          })
          .catch((e) => {
            console.error('[Chat] HTTP send fallback error:', e);
            setMessages((prev) => {
              const idx = prev.findIndex((m) => m.clientMessageId === clientMessageId);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...next[idx], deliveryStatus: 'failed', failed: true, pending: false };
                return next;
              }
              return prev;
            });
          });
      }
    },
    [currentChannel, activeDms, users]
  );

  // Update profile (never sends personal preferences over WebSocket)
  const updateProfile = useCallback((updates: Partial<ChatUser>) => {
    const current = currentUserRef.current;
    if (!current) return;
    const { preferences: _ignoredPrefs, ...safeUpdates } = updates;
    const updated: ChatUser = {
      ...current,
      ...safeUpdates,
      lastActive: Date.now(),
    };
    setCurrentUser(updated);
    try {
      localStorage.setItem(LOCAL_STORAGE_USER_KEY, JSON.stringify(stripUserPreferences(updated)));
    } catch {
      // ignore
    }

    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(
        JSON.stringify({
          type: 'user:update_profile',
          payload: stripUserPreferences(updated),
        })
      );
    }
  }, []);

  // Update status (online / at_gate / busy / away)
  const setStatus = useCallback(
    (status: UserStatus) => {
      const colorMap: Record<UserStatus, string> = {
        online: '#10b981',
        at_gate: '#f59e0b',
        busy: '#f43f5e',
        away: '#64748b',
      };
      updateProfile({ status, color: colorMap[status] || '#10b981' });
    },
    [updateProfile]
  );

  // Broadcast typing indicator
  const setTyping = useCallback(
    (isTyping: boolean) => {
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(
          JSON.stringify({
            type: 'user:typing',
            payload: { channel: currentChannel, isTyping },
          })
        );
      }
    },
    [currentChannel]
  );

  // Pin message
  const pinMessage = useCallback((messageId: string, isPinned: boolean) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(
        JSON.stringify({
          type: 'chat:pin',
          payload: { messageId, isPinned },
        })
      );
    }
  }, []);

  // Edit message
  const editMessage = useCallback((messageId: string, newText: string) => {
    if (!newText.trim()) return;
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(
        JSON.stringify({
          type: 'chat:edit',
          payload: { messageId, newText },
        })
      );
    }
  }, []);

  // Delete message
  const deleteMessage = useCallback((messageId: string) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(
        JSON.stringify({
          type: 'chat:delete',
          payload: { messageId },
        })
      );
    }
  }, []);

  // Send Buzz / Get Attention
  const sendBuzz = useCallback(
    (recipientId?: string, recipientName?: string) => {
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(
          JSON.stringify({
            type: 'chat:buzz',
            payload: {
              channel: currentChannel,
              recipientId,
              recipientName,
              senderName: currentUser?.name || 'Operator',
            },
          })
        );
      }
    },
    [currentChannel, currentUser]
  );

  // Filter messages for active channel (memoized to prevent re-render cascading)
  const channelMessages = useMemo(
    () => messages.filter((m) => m.channel === currentChannel),
    [messages, currentChannel]
  );
  const pinnedMessages = useMemo(
    () => channelMessages.filter((m) => m.isPinned),
    [channelMessages]
  );

  const clearUnread = useCallback(() => {
    setUnreadCount(0);
  }, []);

  // Transmit DXB AOCC broadcast across all app devices synchronously
  const transmitAoccBroadcast = useCallback(
    (broadcastData: {
      text: string;
      mode?: BannerMode;
      marquee?: boolean;
      active?: boolean;
    }) => {
      const operatorName = currentUserRef.current?.name || 'AOCC Duty Controller';
      const payload = {
        text: broadcastData.text.trim(),
        mode: broadcastData.mode || 'INFO',
        marquee: broadcastData.marquee ?? false,
        active: broadcastData.active ?? true,
        updatedBy: operatorName,
      };

      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(
          JSON.stringify({
            type: 'aocc:broadcast_update',
            payload,
          })
        );
      }

      // Also persist and broadcast via HTTP endpoint
      fetch('/api/aocc/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.broadcast) {
            setAoccBroadcast(data.broadcast);
            StandGateStore.applyServerAoccBroadcast(data.broadcast);
          }
        })
        .catch((err) => console.error('[AOCC Broadcast] Transmit error:', err));
    },
    []
  );

  const requestAodbSync = useCallback(() => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'aodb:request_sync', payload: {} }));
    }
  }, []);

  // Sync UserPreferencesStore active user whenever currentUser.id changes and attach personal preferences
  useEffect(() => {
    if (currentUser?.id) {
      UserPreferencesStore.setActiveUser(currentUser.id);
    }
  }, [currentUser?.id]);

  const currentUserPreferences = useUserPreferences(currentUser?.id);
  const currentUserWithPreferences = useMemo<ChatUser>(
    () => ({
      ...currentUser,
      preferences: currentUserPreferences,
    }),
    [currentUser, currentUserPreferences]
  );

  const hasJoined = Boolean(currentUser?.hasJoined && currentUser?.name?.trim());

  return {
    users,
    messages: channelMessages,
    allMessages: messages,
    pinnedMessages,
    currentChannel,
    setCurrentChannel,
    currentUser: currentUserWithPreferences,
    hasJoined,
    joinChat,
    logout,
    isConnected,
    typingUsers: typingUsers[currentChannel] || [],
    unreadCount,
    clearUnread,
    sendMessage,
    updateProfile,
    setStatus,
    setTyping,
    pinMessage,
    editMessage,
    deleteMessage,
    reconnect: connect,
    startPrivateChat,
    closePrivateChat,
    activeDmUser,
    directMessages,
    sendBuzz,
    buzzAlert,
    latestIncomingMessage,
    // Authoritative 60-second AOCC Broadcast & AODB Stream sync
    aoccBroadcast,
    aodbStreamSyncedAt,
    aodbSyncCycle,
    secondsUntilAodbSync,
    aodbStreamFlights,
    transmitAoccBroadcast,
    requestAodbSync,
  };
}
