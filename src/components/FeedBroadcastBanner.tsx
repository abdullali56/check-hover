import React, { useState, useEffect } from 'react';
import { BannerMode } from '../utils/standGateStore';
import { useDXBTheme } from '../utils/themeSystem';
import {
  Info,
  AlertTriangle,
  CloudRain,
  ShieldAlert,
  Plane,
  X,
  Settings,
  Radio,
  Send,
  Sparkles,
  Check,
  Megaphone,
} from 'lucide-react';

interface FeedBroadcastBannerProps {
  mode?: BannerMode;
  text?: string;
  marquee?: boolean;
  syncCycle?: number;
  syncedAt?: number;
  secondsUntilNextSync?: number;
  updatedBy?: string;
  onTransmitBroadcast?: (data: {
    text: string;
    mode?: BannerMode;
    marquee?: boolean;
    active?: boolean;
  }) => void;
  onOpenSettings?: () => void;
  onDismiss?: () => void;
  compact?: boolean;
}

const PRESET_BROADCASTS = [
  {
    label: 'Normal Aerodrome Operations',
    mode: 'INFO' as BannerMode,
    text: 'DXB AOCC OPERATIONAL ADVISORY: All runways & concourses operating under normal schedule. AODB live telemetry active.',
  },
  {
    label: 'Low Visibility Procedures (LVP)',
    mode: 'WEATHER_ALERT' as BannerMode,
    text: 'DXB AOCC ADVISORY: Low Visibility Procedures (LVP) CAT II/III in effect across Runway 12L/30R & 12R/30L. Increased aircraft taxi spacing active.',
  },
  {
    label: 'Peak Wave Concourse Flow',
    mode: 'INFO' as BannerMode,
    text: 'DXB AOCC TRAFFIC FLOW: High transfer volume active in Terminal 3 Concourse A & B. Expedite baggage carousel feeds and gate turnover.',
  },
  {
    label: 'Single Runway Operations',
    mode: 'RUNWAY_OPS' as BannerMode,
    text: 'AIRSIDE OPERATIONS: Runway 12R/30L temporary maintenance friction test in progress. Single runway flow on 12L/30R.',
  },
  {
    label: 'Severe Weather / Gust Alert',
    mode: 'WEATHER_ALERT' as BannerMode,
    text: 'AERODROME WEATHER WARNING: Surface wind gusts up to 34 kts with reduced visibility. Ramp ground handling equipment secured.',
  },
  {
    label: 'Priority Widebody Docking',
    mode: 'RUNWAY_OPS' as BannerMode,
    text: 'STAND CONTROL DIRECTIVE: Priority widebody A380 docking in progress. Stand allocations prioritized for Alpha & Golf concourses.',
  },
  {
    label: 'Airfield Urgent Advisory',
    mode: 'CRITICAL' as BannerMode,
    text: 'CRITICAL AOCC ESCALATION: High inbound congestion wave. All duty station leads report status and expedite remote apron bussing.',
  },
];

export const FeedBroadcastBanner: React.FC<FeedBroadcastBannerProps> = ({
  mode = 'INFO',
  text = 'DXB AOCC OPERATIONAL ADVISORY: All runways & concourses operating under normal schedule. AODB live telemetry active.',
  marquee = false,
  syncCycle = 1,
  syncedAt,
  secondsUntilNextSync = 60,
  updatedBy,
  onTransmitBroadcast,
  onOpenSettings,
  onDismiss,
  compact = false,
}) => {
  useDXBTheme();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [inputText, setInputText] = useState(text);
  const [inputMode, setInputMode] = useState<BannerMode>(mode);
  const [inputMarquee, setInputMarquee] = useState(marquee);
  const [isTransmitting, setIsTransmitting] = useState(false);
  const [successToast, setSuccessToast] = useState(false);
  const [liveSecondsRemaining, setLiveSecondsRemaining] = useState<number>(() => {
    if (syncedAt) {
      const elapsed = Math.max(0, Math.floor((Date.now() - syncedAt) / 1000));
      return Math.max(0, 60 - (elapsed % 60));
    }
    return secondsUntilNextSync;
  });

  useEffect(() => {
    if (!syncedAt) {
      setLiveSecondsRemaining(secondsUntilNextSync);
      return;
    }
    const updateTick = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - syncedAt) / 1000));
      setLiveSecondsRemaining(Math.max(0, 60 - (elapsed % 60)));
    };
    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [syncedAt, secondsUntilNextSync]);

  if (!text || !text.trim()) return null;

  const handleOpenModal = () => {
    setInputText(text);
    setInputMode(mode);
    setInputMarquee(marquee);
    setIsModalOpen(true);
  };

  const handleSendBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    setIsTransmitting(true);
    if (onTransmitBroadcast) {
      onTransmitBroadcast({
        text: inputText.trim(),
        mode: inputMode,
        marquee: inputMarquee,
        active: true,
      });
    }

    setTimeout(() => {
      setIsTransmitting(false);
      setSuccessToast(true);
      setTimeout(() => {
        setSuccessToast(false);
        setIsModalOpen(false);
      }, 900);
    }, 300);
  };

  const getModeStyles = (currentMode: BannerMode = mode) => {
    switch (currentMode) {
      case 'CRITICAL':
        return {
          bg: 'bg-[var(--theme-card)] border-rose-500/60',
          badgeBorder: 'border-rose-500/50 bg-rose-500/10 text-rose-500',
          icon: <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 animate-pulse" />,
          label: 'CRITICAL ALERT',
          messageBg: 'bg-rose-600 text-[var(--theme-on-accent)]',
        };
      case 'WEATHER_ALERT':
        return {
          bg: 'bg-[var(--theme-card)] border-sky-500/60',
          badgeBorder: 'border-sky-500/50 bg-sky-500/10 text-sky-500',
          icon: <CloudRain className="w-4 h-4 text-sky-500 shrink-0 animate-pulse" />,
          label: 'WEATHER ADVISORY',
          messageBg: 'bg-sky-600 text-[var(--theme-on-accent)]',
        };
      case 'RUNWAY_OPS':
        return {
          bg: 'bg-[var(--theme-card)] border-amber-500/60',
          badgeBorder: 'border-amber-500/50 bg-amber-500/10 text-amber-500',
          icon: <Plane className="w-4 h-4 text-amber-500 shrink-0" />,
          label: 'AIRSIDE & RUNWAY',
          messageBg: 'bg-amber-600 text-[var(--theme-on-accent)]',
        };
      case 'SECURITY':
        return {
          bg: 'bg-[var(--theme-card)] border-purple-500/60',
          badgeBorder: 'border-purple-500/50 bg-purple-500/10 text-purple-500',
          icon: <ShieldAlert className="w-4 h-4 text-purple-500 shrink-0" />,
          label: 'SECURITY DIRECTIVE',
          messageBg: 'bg-purple-600 text-[var(--theme-on-accent)]',
        };
      case 'INFO':
      default:
        return {
          bg: 'bg-[var(--theme-card)] border-emerald-500/40',
          badgeBorder: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600',
          icon: <Radio className="w-4 h-4 text-emerald-500 shrink-0 animate-pulse" />,
          label: 'DXB AOCC BROADCAST',
          messageBg: 'bg-red-600 text-[var(--theme-on-accent)]',
        };
    }
  };

  const currentStyle = getModeStyles(mode);

  return (
    <>
      <div
        role="region"
        aria-label="DXB AOCC Operational Broadcast Banner"
        data-design-id="broadcast-banner"
        data-design-name="Broadcast Banner"
        data-design-type="Panel"
        data-design-path="DXB OPS → Broadcasting → Broadcast Banner"
        className={`flight-card-container w-full ${compact ? 'p-2' : 'p-2.5 sm:p-3'} rounded-2xl border ${compact ? 'shadow-sm' : 'shadow-lg'} flex ${compact ? 'flex-row items-center gap-2' : 'flex-col gap-2.5'} font-mono text-xs transition-all duration-200 ease-in-out overflow-hidden ${currentStyle.bg}`}
      >
        {!compact && (<>
        {/* Top Toolbar: Stacked 2 by 2 on top of each other, aligned next to each other */}
        <div className="flex flex-col gap-2">
          {/* Row 1 (2 by 2 aligned next to each other): Icon + Badge + 60s AODB Stream Telemetry */}
          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
            <span className="shrink-0 flex items-center">{currentStyle.icon}</span>
            <span
              data-design-id="broadcast-warning-label"
              data-design-name="Warning Label"
              data-design-type="Badge"
              data-design-path="DXB OPS → Broadcasting → Broadcast Banner → Warning Label"
              className={`flight-feed-interactive px-2.5 py-0.5 rounded text-[11px] font-bold tracking-wider uppercase border shadow-sm transition-all duration-200 ease-in-out hover:scale-105 ${currentStyle.badgeBorder}`}
            >
              {currentStyle.label}
            </span>

            {/* Real-time 60-Second AODB Stream Sync Telemetry Pill matching screenshot */}
            <div className="flight-feed-interactive flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-mono shadow-inner transition-all duration-200 ease-in-out hover:scale-105 bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-emerald-500">
              <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block shrink-0 shadow-[0_0_8px_#10b981]" />
              <span className="font-bold">60s AODB Stream</span>
              <span className="text-emerald-500 font-bold">
                {`${liveSecondsRemaining}s`}
              </span>
              <span className="text-[var(--theme-text-secondary)] font-mono text-[10px]">
                #{syncCycle !== undefined ? syncCycle : '537'}
              </span>
            </div>
          </div>

          {/* Row 2 (2 by 2 aligned next to each other on top of each other): Broadcast Button + Settings + Dismiss */}
          <div className="flex items-center gap-2 flex-wrap">
            {onTransmitBroadcast && (
              <button
                onClick={handleOpenModal}
                data-design-id="broadcast-button"
                data-design-name="Broadcast"
                data-design-type="Button"
                data-design-path="DXB OPS → Broadcasting → Broadcast Banner → Broadcast"
                className="flight-feed-interactive px-3 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500 border border-emerald-500/40 text-[11px] sm:text-xs font-bold flex items-center gap-1.5 transition-all duration-200 ease-in-out hover:scale-105 shadow-lg cursor-pointer"
                title="Broadcast & Sync across all devices in real-time"
              >
                <Megaphone className="w-3.5 h-3.5 text-emerald-500" />
                <span>Broadcast</span>
              </button>
            )}

            {onOpenSettings && (
              <button
                onClick={onOpenSettings}
                className="flight-feed-interactive p-1.5 rounded-lg text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
                title="Configure Operational Banner in Settings"
                aria-label="Configure Operational Banner in Settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}

            {onDismiss && (
              <button
                onClick={onDismiss}
                className="flight-feed-interactive p-1.5 rounded-lg text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
                title="Dismiss Announcement"
                aria-label="Dismiss Announcement"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Subtle Horizontal Divider */}
        <div className="w-full border-b border-[var(--theme-border)]" />
        </>)}
        {compact && <span className="shrink-0 flex items-center" aria-hidden="true">{currentStyle.icon}</span>}

        {/* Bottom Bar: Operational Advisory Red Capsule Message */}
        <div
          className="flex-1 w-full max-w-full overflow-hidden py-0.5 relative min-w-0"
          style={{ contain: 'paint' }}
        >
          {marquee ? (
            <div className="w-full max-w-full overflow-hidden whitespace-nowrap min-w-0">
              <div className="inline-block animate-marquee">
                <span
                  className={`inline-block ${currentStyle.messageBg} font-mono font-bold text-xs sm:text-[12px] px-3.5 py-1.5 rounded-md shadow-md tracking-wide`}
                >
                  {text}
                </span>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-full overflow-hidden min-w-0">
              <span
                className={`block w-full max-w-full truncate ${currentStyle.messageBg} font-mono font-bold text-xs sm:text-[12px] px-3.5 py-1.5 rounded-md shadow-md tracking-wide`}
                title={text}
              >
                {text}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Broadcast Modal: Instant Real-time 60s AODB Sync across all devices */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-fadeIn">
          <div className="relative w-full max-w-xl bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl p-4 sm:p-6 text-[var(--theme-text)] font-sans max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-hover)] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 mb-2">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-500 border border-amber-500/30">
                <Megaphone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black uppercase tracking-wide text-[var(--theme-text)] font-mono">
                  DXB AOCC Operational Broadcast
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] font-mono">
                  Authoritative broadcast stream • Syncs across all app devices every 60 seconds
                </p>
              </div>
            </div>

            {/* Sync telemetry bar */}
            <div className="my-3 px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] border border-emerald-500/30 flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                </span>
                <span className="text-emerald-500 font-bold">AODB 60s Stream Active</span>
              </div>
              <div className="text-[var(--theme-text-secondary)] text-[11px]">
                Cycle #{syncCycle} • Next Tick: <span className="text-emerald-500 font-bold">{liveSecondsRemaining}s</span>
              </div>
            </div>

            <form onSubmit={handleSendBroadcast} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text-secondary)] mb-1.5 uppercase tracking-wider font-mono">
                  Broadcast Message
                </label>
                <textarea
                  rows={3}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Enter official DXB AOCC operational advisory or directive..."
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)] font-mono text-xs sm:text-sm focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all placeholder:text-[var(--theme-text-secondary)]"
                  required
                />
              </div>

              {/* Mode Selection */}
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text-secondary)] mb-2 uppercase tracking-wider font-mono">
                  Severity & Advisory Mode
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {[
                    { id: 'INFO' as BannerMode, label: 'DXB Broadcast', badgeColor: 'bg-emerald-500/20 text-emerald-500 border-emerald-500/40' },
                    { id: 'WEATHER_ALERT' as BannerMode, label: 'Weather Advisory', badgeColor: 'bg-sky-500/20 text-sky-500 border-sky-500/40' },
                    { id: 'RUNWAY_OPS' as BannerMode, label: 'Airside & Runway', badgeColor: 'bg-amber-500/20 text-amber-500 border-amber-500/40' },
                    { id: 'SECURITY' as BannerMode, label: 'Security Directive', badgeColor: 'bg-purple-500/20 text-purple-500 border-purple-500/40' },
                    { id: 'CRITICAL' as BannerMode, label: 'Critical Alert', badgeColor: 'bg-rose-500/20 text-rose-500 border-rose-500/40' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setInputMode(m.id)}
                      className={`p-2 rounded-xl border text-left flex items-center justify-between transition-all font-mono text-[11px] ${
                        inputMode === m.id
                          ? 'border-amber-500 bg-amber-500/10 text-[var(--theme-text)] ring-1 ring-amber-500'
                          : 'border-[var(--theme-border)] bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      <span>{m.label}</span>
                      {inputMode === m.id && <Check className="w-3.5 h-3.5 text-amber-500" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Marquee Ticker Toggle */}
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  id="modalMarquee"
                  checked={inputMarquee}
                  onChange={(e) => setInputMarquee(e.target.checked)}
                  className="w-4 h-4 rounded border-[var(--theme-border)] bg-[var(--theme-input)] text-amber-500 focus:ring-amber-500"
                />
                <label htmlFor="modalMarquee" className="text-xs text-[var(--theme-text-secondary)] font-mono cursor-pointer select-none">
                  Enable animated marquee ticker scroll across all devices
                </label>
              </div>

              {/* Preset Templates */}
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text-secondary)] mb-1.5 uppercase tracking-wider font-mono">
                  DXB Operational Presets
                </label>
                <div className="relative group">
                  <button
                    type="button"
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] transition-colors text-xs font-mono"
                  >
                    <span>Select Preset...</span>
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  </button>
                  <div className="absolute top-full left-0 w-full mt-1 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg shadow-xl hidden group-hover:block z-50 max-h-48 overflow-y-auto">
                    {PRESET_BROADCASTS.map((preset, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setInputText(preset.text);
                          setInputMode(preset.mode);
                        }}
                        className="block w-full text-left px-3 py-2 text-xs text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] font-mono transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[var(--theme-border)]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-mono font-bold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isTransmitting || !inputText.trim()}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-bold font-mono text-xs flex items-center gap-2 shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isTransmitting ? (
                    <span>Syncing...</span>
                  ) : successToast ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Synced across all devices!</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>Transmit to All Devices (60s Sync)</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
