import React, { useEffect, useMemo, useState } from 'react';
import { ViewTab } from '../types/flight';
import { getCurrentDxbShift } from '../utils/flightUtils';
import { useStandGateStore, StandGateStore } from '../utils/standGateStore';
import { useConnectionStatus } from '../utils/liveFlightsStore';
import { useDXBTheme } from '../utils/themeSystem';
import { ModuleRegistry, DxbModuleDefinition } from '../utils/moduleRegistry';
import {
  ToolRegistry,
  OPERATIONS_FOLLOW_UP_TOOL_ID,
  ACTION_PLAN_TOOL_ID,
} from './floating/ToolRegistry';
import { PWAInstallButton } from './PWAInstallButton';
import {
  Radio,
  Clock,
  RefreshCw,
  Layers,
  PlaneLanding,
  PlaneTakeoff,
  FileSpreadsheet,
  Bell,
  Settings,
  MessageSquare,
  Users,
  Maximize,
  Minimize,
  IdCard,
  Cpu,
  Sliders,
  ShieldCheck,
  Moon,
  Sun,
} from 'lucide-react';

interface HeaderProps {
  activeTab: ViewTab;
  onSelectTab: (tab: ViewTab) => void;
  lastFetchedAt?: string;
  isFetching: boolean;
  onRefresh: () => void;
  feedError?: string | null;
  totalFlightsCount: number;
  syncIntervalSeconds?: number;
  secondsUntilSyncOverride?: number;
  aodbSyncedAt?: number;
  syncCycle?: number;
  unreadChatCount?: number;
  onlineUsersCount?: number;
  isChatDrawerOpen?: boolean;
  onToggleChatDrawer?: () => void;
  currentChannelName?: string;
  onTogglePip?: () => void;
  isPipOpen?: boolean;
  onOpenPagingPlacard?: () => void;
  onOpenQuickMap?: () => void;
  onOpenDeveloperCenter?: () => void;
}

const DXB_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function computeSecondsUntilSync(
  syncIntervalSeconds: number,
  secondsUntilSyncOverride?: number,
  aodbSyncedAt?: number,
  lastFetchedAt?: string
): number {
  if (aodbSyncedAt !== undefined) {
    const elapsedSec = Math.max(0, Math.floor((Date.now() - aodbSyncedAt) / 1000));
    return Math.max(0, 60 - (elapsedSec % 60));
  }
  if (secondsUntilSyncOverride !== undefined) {
    return secondsUntilSyncOverride;
  }
  if (lastFetchedAt) {
    const lastTime = new Date(lastFetchedAt).getTime();
    const elapsedSec = Math.max(0, Math.floor((Date.now() - lastTime) / 1000));
    return Math.max(0, syncIntervalSeconds - (elapsedSec % syncIntervalSeconds));
  }
  return syncIntervalSeconds;
}

const HeaderSyncCountdown: React.FC<{
  isFetching: boolean;
  syncIntervalSeconds: number;
  secondsUntilSyncOverride?: number;
  aodbSyncedAt?: number;
  lastFetchedAt?: string;
  compact?: boolean;
}> = React.memo(({
  isFetching,
  syncIntervalSeconds,
  secondsUntilSyncOverride,
  aodbSyncedAt,
  lastFetchedAt,
  compact = false,
}) => {
  const [secondsUntilSync, setSecondsUntilSync] = useState<number>(() =>
    computeSecondsUntilSync(syncIntervalSeconds, secondsUntilSyncOverride, aodbSyncedAt, lastFetchedAt)
  );

  useEffect(() => {
    const update = () => {
      setSecondsUntilSync(
        computeSecondsUntilSync(syncIntervalSeconds, secondsUntilSyncOverride, aodbSyncedAt, lastFetchedAt)
      );
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [syncIntervalSeconds, secondsUntilSyncOverride, aodbSyncedAt, lastFetchedAt]);

  if (compact) {
    return <>{isFetching ? 'Sync' : `${secondsUntilSync}s`}</>;
  }
  return <>{isFetching ? 'Syncing...' : `Next Sync ${secondsUntilSync}s`}</>;
});

const HeaderLiveClockAndShift: React.FC<{ showShift?: boolean }> = React.memo(({ showShift = false }) => {
  const [dxbTime, setDxbTime] = useState<string>(() => DXB_TIME_FORMATTER.format(new Date()));
  const [currentShift, setCurrentShift] = useState<'MORNING' | 'NIGHT'>(() => getCurrentDxbShift());

  useEffect(() => {
    const updateClock = () => {
      setDxbTime(DXB_TIME_FORMATTER.format(new Date()));
      const nextShift = getCurrentDxbShift();
      setCurrentShift((prev) => (prev === nextShift ? prev : nextShift));
    };
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, []);

  if (showShift) {
    return (
      <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] text-xs font-mono shrink-0">
        <span className="text-[var(--theme-text-secondary)] uppercase tracking-wider text-[11px] font-bold">SHIFT</span>
        {currentShift === 'NIGHT' ? (
          <span className="flex items-center gap-1.5 font-bold text-sky-500">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500 shadow-sm shadow-sky-400/60" />
            • Night
          </span>
        ) : (
          <span className="flex items-center gap-1.5 font-bold text-emerald-500">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-400/60" />
            • Morning
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 text-[10px] sm:text-xs font-mono tabular-nums text-[var(--theme-text)] bg-[var(--theme-card-secondary)] px-1.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-[var(--theme-border)] shrink-0">
      <Clock className="w-3 h-3 text-amber-500 shrink-0" />
      <strong className="text-amber-500 font-bold">{dxbTime || '00:00:00'}</strong>
      <span className="hidden sm:inline text-[10px] text-[var(--theme-text-secondary)]">GST</span>
    </div>
  );
});

const HeaderComponent: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  lastFetchedAt,
  isFetching,
  onRefresh,
  syncIntervalSeconds = 60,
  secondsUntilSyncOverride,
  aodbSyncedAt,
  syncCycle,
  unreadChatCount = 0,
  onlineUsersCount = 0,
  isChatDrawerOpen = false,
  onToggleChatDrawer,
  currentChannelName = 'general',
  onOpenDeveloperCenter,
}) => {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const connectionStatus = useConnectionStatus();

  const { effectiveTheme, toggleTheme } = useDXBTheme();

  const getStatusBadgeConfig = () => {
    switch (connectionStatus) {
      case 'Live':
        return {
          pillClass: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500 font-bold',
          dotClass: 'bg-emerald-500',
          pingClass: 'bg-emerald-500',
          label: 'Live',
        };
      case 'Syncing':
        return {
          pillClass: 'bg-sky-500/15 border-sky-500/40 text-sky-500 font-bold',
          dotClass: 'bg-sky-500',
          pingClass: 'bg-sky-500',
          label: 'Syncing',
        };
      case 'Disconnected':
        return {
          pillClass: 'bg-rose-500/15 border-rose-500/50 text-rose-500 font-bold',
          dotClass: 'bg-rose-500',
          pingClass: 'bg-rose-500',
          label: 'Disconnected',
        };
      case 'Stale Data':
      default:
        return {
          pillClass: 'bg-amber-500/15 border-amber-500/50 text-amber-500 font-bold',
          dotClass: 'bg-amber-500',
          pingClass: 'bg-amber-500',
          label: 'Stale Data',
        };
    }
  };

  const statusConfig = getStatusBadgeConfig();

  useEffect(() => {
    const handleFullscreenChange = () => {
      const doc = document as any;
      const fsElement =
        doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement;
      setIsFullscreen(!!fsElement);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      const doc = document as any;
      const docEl = document.documentElement as any;
      const isFs =
        doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement;

      if (!isFs) {
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen({ navigationUI: 'hide' }).catch(() => docEl.requestFullscreen());
        } else if (docEl.webkitRequestFullscreen) {
          await docEl.webkitRequestFullscreen();
        } else if (docEl.mozRequestFullScreen) {
          await docEl.mozRequestFullScreen();
        } else if (docEl.msRequestFullscreen) {
          await docEl.msRequestFullscreen();
        }
      } else {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else if (doc.mozCancelFullScreen) {
          await doc.mozCancelFullScreen();
        } else if (doc.msExitFullscreen) {
          await doc.msExitFullscreen();
        }
      }
    } catch {
      // ignore
    }
  };



  const store = useStandGateStore();
  const [registryVersion, setRegistryVersion] = useState<number>(0);

  useEffect(() => {
    const unsubModules = ModuleRegistry.subscribe(() => setRegistryVersion((v) => v + 1));
    const unsubTools = ToolRegistry.subscribe(() => setRegistryVersion((v) => v + 1));
    return () => {
      unsubModules();
      unsubTools();
    };
  }, []);

  const navItems = useMemo(() => {
    const modules: DxbModuleDefinition[] = ModuleRegistry.getAllModules({ includeDisabled: true });
    const toolIdByTab: Partial<Record<ViewTab, string>> = {
      followup: OPERATIONS_FOLLOW_UP_TOOL_ID,
      action_plan: ACTION_PLAN_TOOL_ID,
    };

    const resolveModuleLabel = (tabId: ViewTab): string => {
      const targetMatch = modules.find((mod) => mod.targetTab === tabId);
      if (targetMatch?.title) return targetMatch.title;

      const toolId = toolIdByTab[tabId];
      if (toolId) {
        const modMatch = ModuleRegistry.getModule(toolId);
        if (modMatch?.title) return modMatch.title;
        const toolMatch = ToolRegistry.getTool(toolId);
        if (toolMatch?.title) return toolMatch.title;
      }

      return '';
    };

    const items: { id: ViewTab; label: string; icon: React.ReactNode }[] = [
      { id: 'all', label: resolveModuleLabel('all'), icon: <Layers className="w-4 h-4 shrink-0" /> },
      { id: 'arrivals', label: resolveModuleLabel('arrivals'), icon: <PlaneLanding className="w-4 h-4 shrink-0" /> },
      { id: 'departures', label: resolveModuleLabel('departures'), icon: <PlaneTakeoff className="w-4 h-4 shrink-0" /> },
      ...(store.operationalSettings.showConnectionAlertsModule !== false
        ? [{ id: 'alerts' as ViewTab, label: resolveModuleLabel('alerts'), icon: <Bell className="w-4 h-4 shrink-0" /> }]
        : []),
      { id: 'followup' as ViewTab, label: resolveModuleLabel('followup'), icon: <ShieldCheck className="w-4 h-4 shrink-0" /> },
      { id: 'action_plan' as ViewTab, label: resolveModuleLabel('action_plan'), icon: <FileSpreadsheet className="w-4 h-4 shrink-0" /> },
      {
        id: 'chat' as ViewTab,
        label: resolveModuleLabel('chat'),
        icon: (
          <div className="relative flex items-center">
            <MessageSquare className="w-4 h-4 shrink-0" />
            {unreadChatCount > 0 ? (
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            ) : onlineUsersCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
            ) : null}
          </div>
        ),
      },
      { id: 'settings', label: resolveModuleLabel('settings'), icon: <Settings className="w-4 h-4 shrink-0" /> },
    ];

    return items;
  }, [registryVersion, store.operationalSettings.showConnectionAlertsModule, unreadChatCount, onlineUsersCount]);

  return (
    <>
    <header
      data-design-id="aocc-header"
      data-design-name="AOCC Header"
      data-design-type="Panel"
      data-design-path="DXB OPS → Top Bar → AOCC Header"
      className="border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] sticky top-0 z-50 w-full max-w-full overflow-x-clip overflow-y-visible"
    >
      <div className="w-full max-w-full px-2.5 sm:px-6 py-1.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 min-w-0">
        {/* Left Section: Brand Title & AODB Stream Indicator */}
        <div className="flex flex-col items-start gap-1 shrink min-w-0">
          <div 
            className="flex flex-col select-none"
            title="DXB OPS · AIRPORT OPERATIONS CONTROL CENTER"
          >
            <div className="flex items-center gap-1.5 sm:gap-2">
              <img
                src="/apple-touch-icon.png"
                alt="DXB OPS Radar Logo"
                className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg border border-amber-500/40 shadow-sm shrink-0 object-cover"
              />
              <span 
                className="text-sm sm:text-base font-black tracking-tight text-[var(--theme-text)] font-sans uppercase select-none"
              >
                DXB OPS
              </span>
            </div>
          </div>

          {/* Mobile Connection Status Pill */}
          <div
            onClick={onOpenDeveloperCenter || onRefresh}
            className={`flex lg:hidden items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono cursor-pointer transition-colors ${statusConfig.pillClass}`}
            title={`Connection Status: ${statusConfig.label} - Click for Diagnostics`}
          >
            <span className="relative flex h-2 w-2">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${statusConfig.pingClass}`}></span>
              <span className={`relative inline-flex rounded-full h-2 w-2 ${statusConfig.dotClass}`}></span>
            </span>
            <span className="font-bold hidden sm:inline">● {statusConfig.label}</span>
            <span className="font-semibold opacity-90 hidden sm:inline text-[var(--theme-text-secondary)]">
              <HeaderSyncCountdown
                isFetching={isFetching}
                syncIntervalSeconds={syncIntervalSeconds}
                secondsUntilSyncOverride={secondsUntilSyncOverride}
                aodbSyncedAt={aodbSyncedAt}
                lastFetchedAt={lastFetchedAt}
                compact
              />
            </span>
          </div>

          {/* Desktop/Tablet Connection Status & AODB Stream Sync Box */}
          <div className="hidden lg:flex items-center gap-1.5">
            <div
              onClick={onOpenDeveloperCenter || onRefresh}
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-mono cursor-pointer transition-all ${statusConfig.pillClass}`}
              title={`Connection Monitoring: ${statusConfig.label}. Click to open Flight Diagnostics.`}
            >
              <span className="relative flex h-2 w-2">
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${statusConfig.pingClass}`}></span>
                <span className={`relative inline-flex rounded-full h-2 w-2 ${statusConfig.dotClass}`}></span>
              </span>
              <span className="font-black tracking-wide">
                ● {statusConfig.label}
              </span>
              <span className="text-[11px] border-l border-[var(--theme-border)] text-[var(--theme-text-secondary)] pl-2">
                <HeaderSyncCountdown
                  isFetching={isFetching}
                  syncIntervalSeconds={syncIntervalSeconds}
                  secondsUntilSyncOverride={secondsUntilSyncOverride}
                  aodbSyncedAt={aodbSyncedAt}
                  lastFetchedAt={lastFetchedAt}
                />
              </span>
              {syncCycle ? (
                <span className="text-[10px] font-semibold border-l border-[var(--theme-border)] text-[var(--theme-text-secondary)] pl-1.5">
                  #{syncCycle}
                </span>
              ) : null}
            </div>

            <button
              onClick={onRefresh}
              disabled={isFetching}
              title="Force Live Data Refresh (Prioritize Live Flight Feed)"
              className="p-2 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-amber-500' : ''}`} />
            </button>
          </div>
        </div>

        {/* Center Navigation Bar (Desktop / Tablet) */}
        <nav
          aria-label="Operational Navigation"
          className="hidden sm:flex order-3 lg:order-none basis-full lg:basis-auto justify-center lg:justify-start flex-wrap lg:flex-nowrap items-center gap-1 bg-[var(--theme-card-secondary)] p-1 rounded-2xl border border-[var(--theme-border)] min-w-0 max-w-full">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`shrink-0 flex flex-col items-center justify-center rounded-xl transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
                  isActive
                    ? 'bg-amber-500 text-[var(--theme-on-warning)] font-extrabold shadow-sm px-2.5 sm:px-3 py-1 min-h-[40px] min-w-[68px] max-w-[132px] md:max-w-[144px] lg:max-w-[144px] gap-0.5'
                    : item.id === 'chat' && unreadChatCount > 0
                    ? 'bg-rose-500 text-[var(--theme-on-accent)] shadow-md shadow-rose-500/30 w-10 min-h-[40px] px-2 py-1.5'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] w-10 min-h-[40px] px-2 py-1.5'
                }`}
              >
                <span className="shrink-0 flex items-center justify-center">{item.icon}</span>
                {isActive ? (
                  <span className="w-full text-center text-[10px] leading-[1.15] font-extrabold tracking-tight truncate lg:whitespace-normal lg:overflow-visible lg:break-words">
                    {item.label}
                  </span>
                ) : (
                  <span className="sr-only">{item.label}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Section: DXB OPS Comms Chat Bar + Fullscreen Button + DUTY SHIFT + Clocks */}
        <div className="flex items-center gap-1.5 sm:gap-2 lg:gap-1.5 shrink-0">
          {/* Gate Change Monitor launcher slot (filled by GateChangeMonitor) — right next to the chat button */}
          <div id="gate-monitor-header-slot" className="flex items-center shrink-0" />

          {/* Dedicated Chat Button in Header — icon only (Desktop / Tablet) */}
          <button
            onClick={onToggleChatDrawer || (() => onSelectTab('chat'))}
            aria-label={`${isChatDrawerOpen ? 'Close Chat' : 'Open Chat'} — ${onlineUsersCount} Online · #${currentChannelName}`}
            className={`relative hidden sm:flex items-center justify-center p-2.5 rounded-xl border transition-all cursor-pointer select-none group ${
              isChatDrawerOpen || activeTab === 'chat'
                ? 'bg-amber-500/15 border-amber-400 text-[var(--theme-text)] shadow-sm ring-1 ring-amber-400/40'
                : unreadChatCount > 0
                ? 'bg-rose-600/20 border-rose-500 text-[var(--theme-text)] animate-pulse shadow-md shadow-rose-600/30'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
            }`}
            title={`${onlineUsersCount} Online · #${currentChannelName}${unreadChatCount > 0 ? ` · ${unreadChatCount} unread` : ''} — ${isChatDrawerOpen ? 'Close Chat' : 'Open Chat'}`}
          >
            <div className="relative flex items-center justify-center">
              <Radio className="w-4 h-4 text-amber-500 animate-pulse" />
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse absolute -top-0.5 -right-0.5" />
            </div>
            {unreadChatCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-[var(--theme-on-accent)] font-mono font-bold text-[10px] leading-[18px] text-center animate-bounce shadow-sm">
                {unreadChatCount}
              </span>
            )}
          </button>

          {/* Dedicated Chat Button in Header — icon only (Mobile) */}
          <button
            onClick={onToggleChatDrawer || (() => onSelectTab('chat'))}
            aria-label={`Chat — ${onlineUsersCount} Online · #${currentChannelName}`}
            className={`relative sm:hidden flex items-center justify-center p-2 rounded-lg border transition-all cursor-pointer shrink-0 ${
              isChatDrawerOpen || activeTab === 'chat'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold border-amber-400'
                : unreadChatCount > 0
                ? 'bg-rose-600 text-[var(--theme-on-accent)] font-bold border-rose-500 animate-pulse'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)]'
            }`}
            title={`${onlineUsersCount} Online · #${currentChannelName} — Chat`}
          >
            <div className="relative flex items-center">
              <Radio className="w-3 h-3 text-amber-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 absolute -top-0.5 -right-0.5" />
            </div>
            {unreadChatCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-0.5 rounded-full bg-rose-600 text-[var(--theme-on-accent)] font-mono font-bold text-[9px] leading-[16px] text-center animate-bounce">
                {unreadChatCount}
              </span>
            )}
          </button>

          {/* Smart Phone PWA Install Button */}
          <PWAInstallButton />

          {/* Top Header Theme Switch Button (Dark / Light) */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={effectiveTheme === 'dxb-dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            title={effectiveTheme === 'dxb-dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            className="p-1 sm:p-2 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] transition-colors flex items-center gap-1.5 text-xs font-mono font-semibold shrink-0 cursor-pointer"
          >
            {effectiveTheme === 'dxb-dark' ? (
              <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500" />
            ) : (
              <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-500" />
            )}
            <span className="hidden xl:inline">
              {effectiveTheme === 'dxb-dark' ? 'Light' : 'Dark'}
            </span>
          </button>

          {/* Top Fullscreen Option Button (Desktop / Tablet) */}
          <button
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            className="hidden sm:flex p-1 sm:p-2 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] transition-colors items-center gap-1 text-xs font-mono font-semibold shrink-0"
          >
            {isFullscreen ? (
               <Minimize className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500" />
            ) : (
               <Maximize className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            )}
            <span className="hidden xl:inline">{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>

          {/* Quick Refresh on Mobile */}
          <button
            onClick={onRefresh}
            disabled={isFetching}
            title="Refresh AODB Feed"
            className="sm:hidden p-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] transition-colors disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-amber-500' : ''}`} />
          </button>

          {/* Duty Shift Pill */}
          <HeaderLiveClockAndShift showShift />

          {/* DXB Live Clock */}
          <HeaderLiveClockAndShift />
        </div>
      </div>
    </header>

    {/* Mobile Bottom Navigation Bar (Visible on < 640px only, touch-friendly) */}
    <nav
      aria-label="Mobile Navigation"
      className="sm:hidden fixed bottom-0 inset-x-0 z-50 border-t border-[var(--theme-border)] bg-[var(--theme-header-bg)]/95 backdrop-blur-md px-1.5 py-1 flex items-center justify-between gap-1 w-full max-w-full shadow-2xl"
    >
      {navItems
        .filter((item) => item.id !== 'chat')
        .map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={`mob-${item.id}`}
              type="button"
              onClick={() => onSelectTab(item.id)}
              title={item.label}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[44px] py-1 rounded-xl transition-all duration-150 flex flex-col items-center justify-center cursor-pointer relative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
                isActive
                  ? 'flex-[2.4] min-w-[72px] max-w-[152px] px-2 gap-0.5 bg-amber-500 text-[var(--theme-on-warning)] font-extrabold shadow-sm'
                  : 'flex-1 min-w-[36px] px-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
              }`}
            >
              <span className="shrink-0 flex items-center justify-center">{item.icon}</span>
              {isActive ? (
                <span className="w-full text-center text-[10px] leading-[1.15] font-sans font-extrabold truncate">
                  {item.label}
                </span>
              ) : (
                <span className="sr-only">{item.label}</span>
              )}
            </button>
          );
        })}
    </nav>
    </>
  );
};

export const Header = React.memo(HeaderComponent);
