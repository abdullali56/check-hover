import React, { useState, useEffect, useRef } from 'react';
import { ArrivalArea, ShiftType, AirlineFilter } from '../types/flight';
import {
  StandGateStore,
  useStandGateStore,
  StandGateMappingItem,
  CountdownFormat,
  BannerMode,
} from '../utils/standGateStore';
import {
  UserPreferencesStore,
  useUserPreferences,
  DXB_OPS_THEMES,
  DXB_THEME_IDS,
  type AppTheme,
  type AppFontFamily,
  type AppDensity,
  type AppAccentColor,
} from '../utils/userPreferencesStore';
import { useDXBTheme } from '../utils/themeSystem';
import { normalizeIdentifier } from '../utils/standGateMapping';
import { validateRemoteStandFormat } from '../utils/remoteStandUtils';
import { useAdminAuth, AdminAuth } from '../utils/adminAuth';
import { AdminAuthModal } from './AdminAuthModal';
import { ChatUser, UserStatus } from '../types/chat';
import {
  useAvailableDirectories,
  DEFAULT_OPERATIONAL_ROLES,
  DEFAULT_DUTY_STATIONS,
} from '../utils/rolesAndStations';
import {
  Settings,
  Plus,
  Trash2,
  Edit3,
  RotateCcw,
  Check,
  Search,
  Download,
  Upload,
  Database,
  Radio,
  Sliders,
  AlertCircle,
  Save,
  Lock,
  Unlock,
  KeyRound,
  User,
  Shield,
  MapPin,
  LogOut,
  Sparkles,
  Palette,
  Eye,
  Layers,
  Type,
  Bell,
  Monitor,
  CheckCircle2,
  Clock,
  Plane,
  CloudRain,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Info,
  Timer,
  FileCode,
  IdCard,
  Cpu,
  Smartphone,
  Route,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

import { PlacardDesignerSettingsTab } from './placard/PlacardDesignerSettingsTab';
import { DxbOpsDeveloperCenter } from './diagnostics/DxbOpsDeveloperCenter';
import { IssueCenter } from './diagnostics/IssueCenter';
import { ThemeAuditor } from './diagnostics/ThemeAuditor';
import { ThemeComplianceCenter } from './diagnostics/ThemeComplianceCenter';
import { FlightRoutingManager } from './FlightRoutingManager';

const ARRIVAL_AREAS: ArrivalArea[] = ['Alpha', 'Golf', 'H1', 'Juliet', 'Charlie', 'Remote'];

const BADGE_COLORS = [
  '#10b981', '#38bdf8', '#f59e0b', '#ec4899', '#8b5cf6',
  '#06b6d4', '#f97316', '#84cc16', '#a855f7', '#14b8a6',
];

export interface SettingsPanelProps {
  currentUser?: ChatUser | null;
  hasJoined?: boolean;
  onJoin?: (profile: {
    name: string;
    role: string;
    station: string;
    status: UserStatus;
    color: string;
  }) => void;
  onUpdateProfile?: (updates: Partial<ChatUser>) => void;
  onLogout?: () => void;
  onStatusChange?: (status: UserStatus) => void;
  users?: ChatUser[];
  onOpenPlacardTool?: () => void;
  onOpenDeveloperTool?: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  currentUser,
  hasJoined = false,
  onJoin,
  onUpdateProfile,
  onLogout,
  onStatusChange,
  users = [],
  onOpenPlacardTool,
  onOpenDeveloperTool,
}) => {
  const store = useStandGateStore();
  const { isAuthorized, logout } = useAdminAuth();

  const [activeTab, setActiveTab] = useState<
    'operator' | 'placard_designer' | 'mappings' | 'remote' | 'operational' | 'ux' | 'components' | 'backup' | 'developer_diagnostics' | 'theme_auditor' | 'theme_compliance' | 'flight_routing'
  >('placard_designer');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [areaFilter, setAreaFilter] = useState<'ALL' | ArrivalArea>('ALL');

  // Admin Auth Modal State for Intercepting Actions
  const [authModal, setAuthModal] = useState<{
    isOpen: boolean;
    title?: string;
    description?: string;
    pendingAction?: () => void;
  }>({ isOpen: false });

  const [showIssueCenter, setShowIssueCenter] = useState(false);



  // ----------------------------------------------------
  // OPERATOR IDENTITY & DIRECTORY STATE
  // ----------------------------------------------------
  const { roles: rolesList, stations: stationsList, saveRoles, saveStations } = useAvailableDirectories();

  const [opName, setOpName] = useState(currentUser?.name || '');
  const [opRole, setOpRole] = useState(currentUser?.role || rolesList[0] || 'SUPERVISOR');
  const [isCustomRole, setIsCustomRole] = useState(false);
  const [customRoleInput, setCustomRoleInput] = useState('');

  const [opStation, setOpStation] = useState(currentUser?.station || stationsList[0] || 'Terminal 3 Concourse A');
  const [isCustomStation, setIsCustomStation] = useState(false);
  const [customStationInput, setCustomStationInput] = useState('');

  const [opStatus, setOpStatus] = useState<UserStatus>(currentUser?.status || 'online');
  const [opColor, setOpColor] = useState(currentUser?.color || '#10b981');

  // Roles & Stations Directories
  const [newRoleName, setNewRoleName] = useState('');
  const [newStationName, setNewStationName] = useState('');

  useEffect(() => {
    if (currentUser) {
      setOpName(currentUser.name || '');
      setOpRole(currentUser.role || 'AOCC Duty Manager');
      setOpStation(currentUser.station || 'AOCC Central Pod 1');
      setOpStatus(currentUser.status || 'online');
      setOpColor(currentUser.color || '#10b981');
    }
  }, [
    currentUser?.name,
    currentUser?.role,
    currentUser?.station,
    currentUser?.status,
    currentUser?.color,
  ]);

  // ----------------------------------------------------
  // MAPPINGS & OPERATIONAL SETTINGS STATE
  // ----------------------------------------------------
  const [editingItem, setEditingItem] = useState<StandGateMappingItem | null>(null);
  const [isAddingNew, setIsAddingNew] = useState<boolean>(false);
  const [formStand, setFormStand] = useState<string>('');
  const [formGate, setFormGate] = useState<string>('');
  const [formArea, setFormArea] = useState<ArrivalArea>('Alpha');

  // Remote Stand / Gate Inputs
  const [newRemoteStand, setNewRemoteStand] = useState<string>('');
  const [remoteStandError, setRemoteStandError] = useState<string | null>(null);
  const [isSavingRemoteStand, setIsSavingRemoteStand] = useState<boolean>(false);
  const [newRemoteGate, setNewRemoteGate] = useState<string>('');

  // Operational Settings Form State
  const [defaultAirline, setDefaultAirline] = useState<AirlineFilter>(
    store.operationalSettings.defaultAirline || 'EK_FZ'
  );
  const [defaultShift, setDefaultShift] = useState<ShiftType>(
    store.operationalSettings.defaultShift || 'CURRENT'
  );
  const [refreshInterval, setRefreshInterval] = useState<number>(
    store.operationalSettings.refreshIntervalSeconds || 60
  );
  const [mctDelayThreshold, setMctDelayThreshold] = useState<number>(
    store.operationalSettings.mctDelayThresholdMinutes || 60
  );
  const [autoHideCompleted, setAutoHideCompleted] = useState<boolean>(
    store.operationalSettings.autoHideCompleted ?? true
  );
  const [autoHideThreshold, setAutoHideThreshold] = useState<number>(
    store.operationalSettings.autoHideThresholdMinutes || 10
  );

  // UX, Personal Themes, Fonts & Shared Banners State
  const { themeSetting: personalTheme, setTheme: setPersonalTheme } = useDXBTheme();
  const userPrefs = useUserPreferences(currentUser?.id);
  const [accentColor, setAccentColor] = useState<AppAccentColor>(
    (userPrefs.layoutPreferences?.accentColor as AppAccentColor) || store.operationalSettings.accentColor || 'amber'
  );
  const [fontFamily, setFontFamily] = useState<AppFontFamily>(
    (userPrefs.layoutPreferences?.fontFamily as AppFontFamily) || store.operationalSettings.fontFamily || 'jakarta'
  );
  const [density, setDensity] = useState<AppDensity>(
    (userPrefs.layoutPreferences?.density as AppDensity) || store.operationalSettings.density || 'comfortable'
  );

  useEffect(() => {
    setAccentColor(
      (userPrefs.layoutPreferences?.accentColor as AppAccentColor) || store.operationalSettings.accentColor || 'amber'
    );
    setFontFamily(
      (userPrefs.layoutPreferences?.fontFamily as AppFontFamily) || store.operationalSettings.fontFamily || 'jakarta'
    );
    setDensity(
      (userPrefs.layoutPreferences?.density as AppDensity) || store.operationalSettings.density || 'comfortable'
    );
  }, [
    userPrefs.layoutPreferences?.accentColor,
    userPrefs.layoutPreferences?.fontFamily,
    userPrefs.layoutPreferences?.density,
    store.operationalSettings.accentColor,
    store.operationalSettings.fontFamily,
    store.operationalSettings.density,
  ]);

  const [showFeedBanner, setShowFeedBanner] = useState<boolean>(store.operationalSettings.showFeedBanner ?? true);
  const [bannerMode, setBannerMode] = useState<BannerMode>(store.operationalSettings.bannerMode || 'INFO');
  const [bannerText, setBannerText] = useState<string>(
    store.operationalSettings.bannerText ||
      'DXB AOCC OPERATIONAL ADVISORY: All runways & concourses operating under normal schedule.'
  );
  const [bannerMarquee, setBannerMarquee] = useState<boolean>(store.operationalSettings.bannerMarquee ?? false);
  const [bannerDurationMinutes, setBannerDurationMinutes] = useState<number>(
    store.operationalSettings.bannerDurationMinutes || 15
  );

  const [countdownFormat, setCountdownFormat] = useState<CountdownFormat>(
    store.operationalSettings.countdownFormat || 'relative'
  );
  const [highlightImminentArrivals, setHighlightImminentArrivals] = useState<boolean>(
    store.operationalSettings.highlightImminentArrivals ?? true
  );
  const [imminentThresholdMinutes, setImminentThresholdMinutes] = useState<number>(
    store.operationalSettings.imminentThresholdMinutes || 30
  );
  const [flashUrgentCountdown, setFlashUrgentCountdown] = useState<boolean>(
    store.operationalSettings.flashUrgentCountdown ?? true
  );

  // Component & Modules Registry State
  const [showArrivalsPanel, setShowArrivalsPanel] = useState<boolean>(
    store.operationalSettings.showArrivalsPanel ?? true
  );
  const [showDeparturesPanel, setShowDeparturesPanel] = useState<boolean>(
    store.operationalSettings.showDeparturesPanel ?? true
  );
  const [showConnectionAlertsModule, setShowConnectionAlertsModule] = useState<boolean>(
    store.operationalSettings.showConnectionAlertsModule ?? true
  );
  const [showQuickMapButtons, setShowQuickMapButtons] = useState<boolean>(
    store.operationalSettings.showQuickMapButtons ?? true
  );
  const [showDutyShiftClocks, setShowDutyShiftClocks] = useState<boolean>(
    store.operationalSettings.showDutyShiftClocks ?? true
  );
  const [showAodbAutoSync, setShowAodbAutoSync] = useState<boolean>(
    store.operationalSettings.showAodbAutoSync ?? true
  );
  const [showCounters, setShowCounters] = useState<boolean>(store.operationalSettings.showCounters ?? true);
  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState<boolean>(
    store.operationalSettings.soundAlertsEnabled ?? true
  );

  // Hide Box Controls (Field Visibility Toggles)
  const [showBaggageBeltField, setShowBaggageBeltField] = useState<boolean>(
    store.operationalSettings.showBaggageBeltField ?? true
  );
  const [showCodesharesField, setShowCodesharesField] = useState<boolean>(
    store.operationalSettings.showCodesharesField ?? true
  );
  const [showStandGateColumn, setShowStandGateColumn] = useState<boolean>(
    store.operationalSettings.showStandGateColumn ?? true
  );
  const [showAodbMasterId, setShowAodbMasterId] = useState<boolean>(
    store.operationalSettings.showAodbMasterId ?? true
  );
  const [showAutoPlacardInAocc, setShowAutoPlacardInAocc] = useState<boolean>(
    store.operationalSettings.showAutoPlacardInAocc ?? false
  );

  // T3 Gate Conflict Indicator Controls
  const [showGateConflictIndicator, setShowGateConflictIndicator] = useState<boolean>(
    store.operationalSettings.showGateConflictIndicator ?? true
  );
  const [gateConflictWindowMinutes, setGateConflictWindowMinutes] = useState<number>(
    store.operationalSettings.gateConflictWindowMinutes || 30
  );
  const [gateConflictTerminalOnly, setGateConflictTerminalOnly] = useState<'3' | 'ALL'>(
    store.operationalSettings.gateConflictTerminalOnly || '3'
  );

  // Custom Registered Extensible Modules
  const [customModules, setCustomModules] = useState<
    Array<{ id: string; name: string; path: string; enabled: boolean; description: string }>
  >(() => {
    try {
      const saved = localStorage.getItem('dxb_custom_registered_components_v1');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [
      {
        id: 'weather_radar',
        name: 'Aerodrome METAR / Weather Radar',
        path: 'src/components/WeatherRadar.tsx',
        enabled: true,
        description: 'Live OMDB airport winds, runway visual range (RVR), QNH pressure & CAT-II/III visibility telemetry.',
      },
      {
        id: 'turnaround_tracker',
        name: 'Aircraft Turnaround Ground Milestone Tracker',
        path: 'src/components/TurnaroundTracker.tsx',
        enabled: true,
        description: 'Target Off-Block Time (TOBT), fueling, pushback tug & baggage loading sequence timestamps.',
      },
      {
        id: 'slot_coordinator',
        name: 'ATC Slot & Air Traffic Flow Management (ATFM)',
        path: 'src/components/SlotCoordinator.tsx',
        enabled: false,
        description: 'Calculated Take-Off Time (CTOT) slot tolerances and departure sequencing.',
      },
    ];
  });

  const [newModuleName, setNewModuleName] = useState('');
  const [newModulePath, setNewModulePath] = useState('');
  const [newModuleDesc, setNewModuleDesc] = useState('');

  // Backup / Import State
  const [jsonInput, setJsonInput] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError?: boolean } | null>(
    null
  );
  const statusTimeoutRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (statusTimeoutRef.current) {
        clearTimeout(statusTimeoutRef.current);
      }
    };
  }, []);

  const showStatus = (text: string, isError = false) => {
    setStatusMessage({ text, isError });
    if (statusTimeoutRef.current) {
      clearTimeout(statusTimeoutRef.current);
    }
    statusTimeoutRef.current = setTimeout(() => setStatusMessage(null), 4000);
  };

  /**
   * Helper to ensure an action requires admin password
   */
  const requireAuth = (action: () => void, title?: string, description?: string) => {
    if (isAuthorized || AdminAuth.isAuthorized()) {
      action();
    } else {
      setAuthModal({
        isOpen: true,
        title: title || 'Admin Password Required',
        description:
          description || 'Enter administrative password to modify, delete, or save settings.',
        pendingAction: action,
      });
    }
  };

  // ----------------------------------------------------
  // OPERATOR IDENTITY ACTIONS
  // ----------------------------------------------------
  const handleSaveOperatorIdentity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!opName.trim()) {
      showStatus('Please enter an operator name.', true);
      return;
    }

    const finalRole = isCustomRole ? customRoleInput.trim() || opRole : opRole;
    const finalStation = isCustomStation ? customStationInput.trim() || opStation : opStation;

    if (onUpdateProfile && hasJoined) {
      onUpdateProfile({
        name: opName.trim(),
        role: finalRole,
        station: finalStation,
        status: opStatus,
        color: opColor,
      });
    } else if (onJoin) {
      onJoin({
        name: opName.trim(),
        role: finalRole,
        station: finalStation,
        status: opStatus,
        color: opColor,
      });
    }

    showStatus('✓ Operator identity saved & broadcasted across live chat!');
  };

  const handleAddNewRole = (e: React.FormEvent) => {
    e.preventDefault();
    requireAuth(() => {
      const trimmed = newRoleName.trim();
      if (!trimmed) return;
      if (rolesList.includes(trimmed)) {
        showStatus('Role already exists in directory.', true);
        return;
      }
      const updated = [...rolesList, trimmed];
      saveRoles(updated);
      setNewRoleName('');
      showStatus(`✓ Added new operational role: ${trimmed}`);
    }, 'Add Operational Role', 'Admin authorization required to modify operational roles directory.');
  };

  const handleDeleteRole = (roleToDelete: string) => {
    const authorized = isAuthorized || AdminAuth.isAuthorized();
    const executeDelete = () => {
      if (rolesList.length <= 1) {
        showStatus('Cannot delete the only remaining role.', true);
        return;
      }
      const updated = rolesList.filter((r) => r !== roleToDelete);
      saveRoles(updated);
      if (opRole === roleToDelete) {
        setOpRole(updated[0]);
      }
      showStatus(`✓ Removed role: ${roleToDelete}`);
    };

    if (!authorized) {
      setAuthModal({
        isOpen: true,
        title: 'Admin Password Required',
        description: `Admin authorization required to remove role ${roleToDelete}.`,
        pendingAction: executeDelete,
      });
      return;
    }
    executeDelete();
  };

  const handleAddNewStation = (e: React.FormEvent) => {
    e.preventDefault();
    requireAuth(() => {
      const trimmed = newStationName.trim();
      if (!trimmed) return;
      if (stationsList.includes(trimmed)) {
        showStatus('Duty station already exists in directory.', true);
        return;
      }
      const updated = [...stationsList, trimmed];
      saveStations(updated);
      setNewStationName('');
      showStatus(`✓ Added new duty station: ${trimmed}`);
    }, 'Add Duty Station', 'Admin authorization required to modify duty stations directory.');
  };

  const handleDeleteStation = (stationToDelete: string) => {
    const authorized = isAuthorized || AdminAuth.isAuthorized();
    const executeDelete = () => {
      if (stationsList.length <= 1) {
        showStatus('Cannot delete the only remaining duty station.', true);
        return;
      }
      const updated = stationsList.filter((s) => s !== stationToDelete);
      saveStations(updated);
      if (opStation === stationToDelete) {
        setOpStation(updated[0]);
      }
      showStatus(`✓ Removed duty station: ${stationToDelete}`);
    };

    if (!authorized) {
      setAuthModal({
        isOpen: true,
        title: 'Admin Password Required',
        description: `Admin authorization required to remove duty station ${stationToDelete}.`,
        pendingAction: executeDelete,
      });
      return;
    }
    executeDelete();
  };

  const handleResetDirectories = () => {
    requireAuth(() => {
      saveRoles(DEFAULT_OPERATIONAL_ROLES);
      saveStations(DEFAULT_DUTY_STATIONS);
      showStatus('✓ Reset operational roles and duty stations to default DXB directory.');
    }, 'Reset Directories', 'Admin authorization required to reset directories.');
  };

  // ----------------------------------------------------
  // STAND / GATE HANDLERS
  // ----------------------------------------------------
  const handleStartEdit = (item: StandGateMappingItem) => {
    requireAuth(() => {
      setEditingItem(item);
      setFormStand(item.stand);
      setFormGate(item.gate);
      setFormArea(item.area);
      setIsAddingNew(false);
    }, 'Admin Authorization Required', 'Password required to edit stand & gate mappings.');
  };

  const handleStartAdd = () => {
    requireAuth(() => {
      setEditingItem(null);
      setFormStand('');
      setFormGate('');
      setFormArea('Alpha');
      setIsAddingNew(true);
    }, 'Admin Authorization Required', 'Password required to add new stand & gate mappings.');
  };

  const handleCancelForm = () => {
    setEditingItem(null);
    setIsAddingNew(false);
    setFormStand('');
    setFormGate('');
  };

  const handleSaveMapping = (e: React.FormEvent) => {
    e.preventDefault();
    requireAuth(() => {
      const standNorm = normalizeIdentifier(formStand);
      const gateNorm = normalizeIdentifier(formGate);

      if (!standNorm || !gateNorm) {
        showStatus('Stand and Gate identifiers are both required.', true);
        return;
      }

      if (editingItem) {
        const oldStandNorm = normalizeIdentifier(editingItem.stand);
        if (oldStandNorm && oldStandNorm !== standNorm) {
          StandGateStore.deleteMapping(editingItem.id || editingItem.stand);
        }
        StandGateStore.upsertMapping(standNorm, gateNorm, formArea, true);
        showStatus(`✓ Updated Stand ${standNorm} ↔ Gate ${gateNorm} (${formArea} Area)`);
        handleCancelForm();
      } else {
        StandGateStore.upsertMapping(standNorm, gateNorm, formArea, true);
        showStatus(`✓ Added Stand ${standNorm} ↔ Gate ${gateNorm} (${formArea} Area)`);
        handleCancelForm();
      }
    }, 'Save Changes', 'Admin authorization needed to write to airport master database.');
  };

  const handleDelete = (itemOrId: StandGateMappingItem | string) => {
    const standName = typeof itemOrId === 'string' ? itemOrId : itemOrId.stand;
    const itemId = typeof itemOrId === 'string' ? itemOrId : (itemOrId.id || itemOrId.stand);

    requireAuth(() => {
      StandGateStore.deleteMapping(itemId);
      StandGateStore.deleteMapping(standName);
      showStatus(`✓ Deleted mapping for Stand ${standName}`);
      if (editingItem && (editingItem.stand === standName || editingItem.id === itemId)) {
        handleCancelForm();
      }
    }, 'Delete Mapping', `Admin authorization required to delete stand mapping for ${standName}.`);
  };

  const handleAddRemoteStand = (e: React.FormEvent) => {
    e.preventDefault();
    setRemoteStandError(null);
    const validation = validateRemoteStandFormat(newRemoteStand);
    if (!validation.valid) {
      setRemoteStandError(validation.error || 'Invalid stand format.');
      return;
    }

    requireAuth(async () => {
      setIsSavingRemoteStand(true);
      const actorName = currentUser?.name?.trim() || 'Admin Supervisor';
      const result = await StandGateStore.addRemoteArrivalStand(validation.normalized, actorName);
      setIsSavingRemoteStand(false);
      if (!result.success) {
        const msg = result.error || `Failed to save Remote Stand ${validation.normalized}.`;
        setRemoteStandError(msg);
        showStatus(msg, true);
        return;
      }
      showStatus(`✓ Saved Remote Stand ${result.stand} (sorted A-Z & synced for all users)`);
      setNewRemoteStand('');
    }, 'Add Remote Stand', 'Admin password required.');
  };

  const handleDeleteRemoteStand = (stand: string) => {
    setRemoteStandError(null);
    requireAuth(async () => {
      setIsSavingRemoteStand(true);
      const actorName = currentUser?.name?.trim() || 'Admin Supervisor';
      const result = await StandGateStore.removeRemoteArrivalStand(stand, actorName);
      setIsSavingRemoteStand(false);
      if (!result.success) {
        const msg = result.error || `Failed to remove Remote Stand ${stand}.`;
        setRemoteStandError(msg);
        showStatus(msg, true);
        return;
      }
      showStatus(`Removed Remote Stand ${stand} (synced for all users)`);
    }, 'Remove Remote Stand', 'Admin password required.');
  };

  const handleAddRemoteGate = (e: React.FormEvent) => {
    e.preventDefault();
    requireAuth(() => {
      const gate = newRemoteGate.trim().toUpperCase();
      if (!gate) return;
      StandGateStore.addRemoteDepartureGate(gate);
      showStatus(`Added Remote Gate ${gate}`);
      setNewRemoteGate('');
    }, 'Add Remote Gate', 'Admin password required.');
  };

  const handleDeleteRemoteGate = (gate: string) => {
    requireAuth(() => {
      StandGateStore.removeRemoteDepartureGate(gate);
      showStatus(`Removed Remote Gate ${gate}`);
    }, 'Remove Remote Gate', 'Admin password required.');
  };

  const handleSaveOperational = (e: React.FormEvent) => {
    e.preventDefault();
    requireAuth(() => {
      StandGateStore.updateOperationalSettings({
        defaultAirline,
        defaultShift,
        refreshIntervalSeconds: Number(refreshInterval),
        mctDelayThresholdMinutes: Number(mctDelayThreshold),
        autoHideCompleted,
        autoHideThresholdMinutes: Number(autoHideThreshold),
        showConnectionAlertsModule,
        showBaggageBeltField,
        showCodesharesField,
        showStandGateColumn,
        showAodbMasterId,
        showAutoPlacardInAocc,
        showGateConflictIndicator,
        gateConflictWindowMinutes: Number(gateConflictWindowMinutes),
        gateConflictTerminalOnly,
      });
      showStatus('Saved operational preferences and field visibility options.');
    }, 'Save Preferences', 'Admin password required to update global display preferences.');
  };

  const handleSaveUxSettings = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    // Save personal visual preferences (theme, font, density, accentColor) strictly per user
    UserPreferencesStore.updateUserPreferences(
      {
        theme: personalTheme,
        layoutPreferences: {
          accentColor,
          fontFamily,
          density,
        },
      },
      currentUser?.id
    );

    // Synchronize ONLY shared operational banner & countdown settings (NEVER theme)
    StandGateStore.updateOperationalSettings({
      showFeedBanner,
      bannerMode,
      bannerText,
      bannerMarquee,
      bannerDurationMinutes: Number(bannerDurationMinutes),
      countdownFormat,
      highlightImminentArrivals,
      imminentThresholdMinutes: Number(imminentThresholdMinutes),
      flashUrgentCountdown,
    });

    // Synchronize DXB AOCC broadcast across all devices via AODB stream
    fetch('/api/aocc/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: bannerText,
        mode: bannerMode,
        marquee: bannerMarquee,
        active: showFeedBanner,
        updatedBy: currentUser?.name || 'AOCC Controller',
      }),
    }).catch(() => {});

    showStatus('✓ Personal theme saved locally & operational broadcast updated.');
  };

  const handleSaveComponents = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    StandGateStore.updateOperationalSettings({
      showArrivalsPanel,
      showDeparturesPanel,
      showConnectionAlertsModule,
      showQuickMapButtons,
      showDutyShiftClocks,
      showAodbAutoSync,
      showCounters,
      soundAlertsEnabled,
      showBaggageBeltField,
      showCodesharesField,
      showStandGateColumn,
      showAodbMasterId,
    });
    try {
      localStorage.setItem('dxb_custom_registered_components_v1', JSON.stringify(customModules));
    } catch {}
    showStatus('✓ Component & modules registry updated and persisted.');
  };

  const handleToggleCustomModule = (id: string) => {
    const updated = customModules.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m));
    setCustomModules(updated);
    try {
      localStorage.setItem('dxb_custom_registered_components_v1', JSON.stringify(updated));
    } catch {}
    showStatus('✓ Module status toggled');
  };

  const handleAddCustomModule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModuleName.trim() || !newModulePath.trim()) return;
    const newMod = {
      id: `custom_${Date.now()}`,
      name: newModuleName.trim(),
      path: newModulePath.trim(),
      enabled: true,
      description: newModuleDesc.trim() || 'Custom operational flight extension module.',
    };
    const updated = [...customModules, newMod];
    setCustomModules(updated);
    try {
      localStorage.setItem('dxb_custom_registered_components_v1', JSON.stringify(updated));
    } catch {}
    setNewModuleName('');
    setNewModulePath('');
    setNewModuleDesc('');
    showStatus(`✓ Registered new operational module: ${newMod.name}`);
  };

  const handleDeleteCustomModule = (id: string) => {
    const updated = customModules.filter((m) => m.id !== id);
    setCustomModules(updated);
    try {
      localStorage.setItem('dxb_custom_registered_components_v1', JSON.stringify(updated));
    } catch {}
    showStatus('Removed custom module');
  };

  const handleReset = () => {
    requireAuth(() => {
      StandGateStore.resetToDefaults();
      setDefaultAirline('EK_FZ');
      setDefaultShift('CURRENT');
      setRefreshInterval(60);
      setMctDelayThreshold(60);
      setAutoHideCompleted(true);
      setAutoHideThreshold(10);
      UserPreferencesStore.resetUserPreferences(currentUser?.id);
      setAccentColor('amber');
      setFontFamily('jakarta');
      setDensity('comfortable');
      setShowFeedBanner(true);
      setBannerMode('INFO');
      setBannerText('DXB AOCC OPERATIONAL ADVISORY: All runways & concourses operating under normal schedule. AODB live telemetry active.');
      setBannerMarquee(false);
      setCountdownFormat('relative');
      setHighlightImminentArrivals(true);
      setImminentThresholdMinutes(30);
      setFlashUrgentCountdown(true);
      setShowArrivalsPanel(true);
      setShowDeparturesPanel(true);
      setShowConnectionAlertsModule(true);
      setShowQuickMapButtons(true);
      setShowDutyShiftClocks(true);
      setShowAodbAutoSync(true);
      setShowCounters(true);
      setSoundAlertsEnabled(true);
      setShowBaggageBeltField(true);
      setShowCodesharesField(true);
      setShowStandGateColumn(true);
      setShowAodbMasterId(true);
      setShowGateConflictIndicator(true);
      setGateConflictWindowMinutes(30);
      setGateConflictTerminalOnly('3');
      showStatus('All airport mappings, remote stands, and operational settings restored to factory defaults.');
    }, 'Reset Master Database', 'CRITICAL: Admin authorization required to wipe all custom mappings.');
  };

  const handleExport = () => {
    const jsonStr = StandGateStore.exportToJson();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dxb-aocc-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus('Configuration backup downloaded.');
  };

  const handleImport = () => {
    requireAuth(() => {
      if (!jsonInput.trim()) {
        showStatus('Please paste configuration JSON before applying.', true);
        return;
      }
      const success = StandGateStore.importFromJson(jsonInput);
      if (success) {
        showStatus('Successfully restored airport configuration from JSON backup.');
        setJsonInput('');
      } else {
        showStatus('Invalid JSON format or missing required stand/gate mapping schema.', true);
      }
    }, 'Import Configuration', 'Admin password required to overwrite airport database.');
  };

  // Filtered mappings list
  const filteredMappings = store.arrivalMappings.filter((m) => {
    if (areaFilter !== 'ALL' && m.area !== areaFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      return (
        m.stand.toLowerCase().includes(q) ||
        m.gate.toLowerCase().includes(q) ||
        m.area.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="bg-[var(--theme-card)]/90 rounded-xl border border-[var(--theme-border)] shadow-xl overflow-hidden flex flex-col min-h-[650px]">
      {/* Header */}
      <div className="px-3 py-3 sm:px-6 sm:py-4 border-b border-[var(--theme-border)] bg-[var(--theme-bg)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Settings className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--theme-text)] tracking-tight font-sans">
              Operational Settings & Control Manager
            </h2>
            <div className="text-[11px] text-[var(--theme-text-secondary)] font-mono">
              Operator Callsigns, Role & Station Directories, Stand/Gate Mappings & Display Controls
            </div>
          </div>
        </div>

        {/* Admin Lock / Unlock Status & Quick Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {isAuthorized ? (
            <div className="flex items-center gap-2 bg-emerald-500/15 border border-emerald-500/40 px-3 py-1.5 rounded-lg text-emerald-300 text-xs font-semibold">
              <Unlock className="w-3.5 h-3.5" />
              <span>Admin Mode Active</span>
              <button
                onClick={logout}
                className="ml-1 text-[11px] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] underline font-mono"
              >
                Lock
              </button>
            </div>
          ) : (
            <button
              onClick={() => requireAuth(() => showStatus('Admin Mode unlocked!'))}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:text-[var(--theme-text)] bg-amber-500/15 hover:bg-amber-500/25 rounded-lg border border-amber-500/30 transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Unlock Admin Mode</span>
            </button>
          )}

          <button
            onClick={handleReset}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:text-[var(--theme-text)] bg-rose-500/10 hover:bg-rose-500/20 rounded-lg border border-rose-500/30 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>

          {onOpenDeveloperTool && (
            <button
              onClick={onOpenDeveloperTool}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:text-[var(--theme-text)] bg-amber-500/15 hover:bg-amber-500/25 rounded-lg border border-amber-500/30 transition-colors cursor-pointer"
              title="Open Floating DXB OPS Developer Center Window"
            >
              <Cpu className="w-3.5 h-3.5 text-amber-400" />
              <span>Developer Console</span>
            </button>
          )}
          
          <button
            onClick={() => setShowIssueCenter(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:text-[var(--theme-text)] bg-sky-500/15 hover:bg-sky-500/25 rounded-lg border border-sky-500/30 transition-colors cursor-pointer"
            title="Open DXB OPS Issue Center"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-sky-400" />
            <span>Issue Center</span>
          </button>
        </div>
      </div>

      {showIssueCenter && (
        <IssueCenter onClose={() => setShowIssueCenter(false)} />
      )}

      {/* Sub-Navigation Tabs */}
      <div className="border-b border-[var(--theme-border)] bg-[var(--theme-bg)]/40 px-3 sm:px-6 flex items-center gap-2 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveTab('flight_routing')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'flight_routing'
              ? 'border-amber-500 text-amber-400 bg-amber-500/10 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Route className="w-3.5 h-3.5 text-amber-400" />
          <span>Flight Routing Manager</span>
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
            EK652 = CMB/MLE
          </span>
        </button>
        <button
          onClick={() => setActiveTab('placard_designer')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'placard_designer'
              ? 'border-amber-500 text-amber-400 bg-amber-500/10 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <IdCard className="w-3.5 h-3.5 text-amber-400" />
          <span>Auto-Adjusting Placard Layouts</span>
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
            1, 2, 3, 4, 5+ Dest
          </span>
        </button>
        <button
          onClick={() => setActiveTab('operator')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'operator'
              ? 'border-amber-500 text-amber-400 bg-amber-500/5 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span>Operator Callsign & Chat</span>
        </button>
        <button
          onClick={() => setActiveTab('ux')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'ux'
              ? 'border-amber-500 text-amber-400 bg-amber-500/5 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          <span>UX, Themes, Fonts & Countdowns</span>
        </button>
        <button
          onClick={() => setActiveTab('theme_auditor')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'theme_auditor'
              ? 'border-amber-500 text-amber-400 bg-amber-500/10 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Palette className="w-3.5 h-3.5 text-amber-400" />
          <span>Theme Auditor</span>
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
            System Architecture
          </span>
        </button>
        <button
          onClick={() => setActiveTab('theme_compliance')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'theme_compliance'
              ? 'border-amber-500 text-amber-400 bg-amber-500/10 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>Theme Compliance Center</span>
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
            Automated Audit
          </span>
        </button>
        <button
          onClick={() => setActiveTab('components')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'components'
              ? 'border-amber-500 text-amber-400 bg-amber-500/5 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Components & Modules Registry</span>
        </button>
        <button
          onClick={() => setActiveTab('mappings')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'mappings'
              ? 'border-amber-500 text-amber-400 bg-amber-500/5 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span>Stand ↔ Gate Mappings ({store.arrivalMappings.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('remote')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'remote'
              ? 'border-amber-500 text-amber-400 bg-amber-500/5 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span>Remote Stands ({store.remoteArrivalStands.length}) & Remote Gates ({store.remoteDepartureGates.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('operational')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'operational'
              ? 'border-amber-500 text-amber-400 bg-amber-500/5 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Operational Preferences & MCT</span>
        </button>
        <button
          onClick={() => setActiveTab('backup')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'backup'
              ? 'border-amber-500 text-amber-400 bg-amber-500/5 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Backup & Export</span>
        </button>
        <button
          onClick={() => setActiveTab('developer_diagnostics')}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'developer_diagnostics'
              ? 'border-amber-500 text-amber-400 bg-amber-500/10 font-bold'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Cpu className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
          <span>Developer Diagnostics</span>
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
            Self-Diagnosing
          </span>
        </button>
      </div>

      {/* Global Status Banner */}
      {statusMessage && (
        <div
          className={`px-6 py-2.5 text-xs font-semibold flex items-center gap-2 ${
            statusMessage.isError
              ? 'bg-rose-500/15 text-rose-300 border-b border-rose-500/30'
              : 'bg-emerald-500/15 text-emerald-300 border-b border-emerald-500/30'
          }`}
        >
          {statusMessage.isError ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {activeTab === 'flight_routing' && (
        <div className="p-6 space-y-6 flex-1 overflow-y-auto">
          <FlightRoutingManager currentUser={currentUser} onStatusMessage={showStatus} />
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: PAGING PLACARD DESIGNER & EXAMPLES (1, 2, 3, 4, 5+ DESTINATIONS)      */}
      {/* ========================================================================= */}
      {activeTab === 'placard_designer' && (
        <div className="p-6 space-y-6 flex-1 overflow-y-auto">
          <PlacardDesignerSettingsTab
            onOpenPlacardTool={onOpenPlacardTool}
            showStatusBanner={showStatus}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 0: OPERATOR IDENTITY, ROLES & STATIONS DIRECTORY                      */}
      {/* ========================================================================= */}
      {activeTab === 'operator' && (
        <div className="p-6 space-y-8 flex-1 overflow-y-auto">
          {/* Section 1: Active Controller Profile Configuration */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-6 relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-sky-500 to-emerald-500" />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div>
                <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                  <User className="w-4 h-4 text-amber-400" />
                  Active Controller Callsign & Duty Station
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] mt-0.5">
                  Update your operator name, change your assigned operational role, or relocate your duty station.
                </p>
              </div>

              {hasJoined && onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 hover:text-rose-200 font-bold text-xs border border-rose-500/40 transition-colors flex items-center gap-1.5 self-start sm:self-auto"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Log Out / Shift Handover</span>
                </button>
              )}
            </div>

            <form onSubmit={handleSaveOperatorIdentity} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* 1. Name / Mobile or EXT. */}
                <div>
                  <label className="block text-xs font-mono font-bold text-[var(--theme-text-secondary)] mb-1.5 flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-amber-400" />
                    Operator Name / Mobile or EXT. <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={opName}
                    onChange={(e) => setOpName(e.target.value)}
                    placeholder="e.g. Abdullah Ali / Number"
                    className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] placeholder-slate-500 focus:outline-none focus:border-amber-500 font-sans"
                  />
                </div>

                {/* 2. Operational Role */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5 text-sky-400" />
                      Operational Role
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomRole(!isCustomRole)}
                      className="text-[10px] text-amber-400 hover:text-amber-300 font-mono underline"
                    >
                      {isCustomRole ? 'Choose Preset' : '+ Custom Role'}
                    </button>
                  </div>

                  {isCustomRole ? (
                    <input
                      type="text"
                      value={customRoleInput}
                      onChange={(e) => setCustomRoleInput(e.target.value)}
                      placeholder="e.g. De-icing Coordinator"
                      className="w-full bg-[var(--theme-card)] border border-amber-500/60 rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] focus:outline-none font-sans"
                    />
                  ) : (
                    <select
                      value={opRole}
                      onChange={(e) => setOpRole(e.target.value)}
                      className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                    >
                      {rolesList.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* 3. Duty Station / Location */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                      Duty Station / Location
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomStation(!isCustomStation)}
                      className="text-[10px] text-amber-400 hover:text-amber-300 font-mono underline"
                    >
                      {isCustomStation ? 'Choose Preset' : '+ Custom Station'}
                    </button>
                  </div>

                  {isCustomStation ? (
                    <input
                      type="text"
                      value={customStationInput}
                      onChange={(e) => setCustomStationInput(e.target.value)}
                      placeholder="e.g. Apron Stand 504 Operations Office"
                      className="w-full bg-[var(--theme-card)] border border-amber-500/60 rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] focus:outline-none font-sans"
                    />
                  ) : (
                    <select
                      value={opStation}
                      onChange={(e) => setOpStation(e.target.value)}
                      className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                    >
                      {stationsList.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* 4. Duty Status */}
                <div>
                  <label className="block text-xs font-mono font-bold text-[var(--theme-text-secondary)] mb-1.5">
                    Duty Status
                  </label>
                  <select
                    value={opStatus}
                    onChange={(e) => setOpStatus(e.target.value as UserStatus)}
                    className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500"
                  >
                    <option value="online">🟢 Active On Duty</option>
                    <option value="at_gate">🟠 At Stand / Gate</option>
                    <option value="busy">🔴 Busy / High Load</option>
                    <option value="away">⚪ Away / On Break</option>
                  </select>
                </div>
              </div>

              {/* Color Accent & Save Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-[var(--theme-border)]">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono text-[var(--theme-text-secondary)]">Badge Color Accent:</span>
                  <div className="flex items-center gap-2">
                    {BADGE_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setOpColor(c)}
                        className={`w-6 h-6 rounded-full transition-transform ${
                          opColor === c
                            ? 'scale-125 ring-2 ring-[var(--theme-text)] ring-offset-2 ring-offset-[var(--theme-bg)]'
                            : 'hover:scale-110'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-bold text-xs transition-colors flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 font-sans"
                >
                  <Save className="w-4 h-4" />
                  <span>Save & Sync Identity to Airfield Chat</span>
                </button>
              </div>
            </form>
          </div>

          {/* Section 2: Directory Management (Roles & Stations) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Operational Roles Directory */}
            <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-sky-400 uppercase font-mono tracking-wider flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5" />
                    Operational Roles Directory ({rolesList.length})
                  </h4>
                </div>
                <p className="text-[11px] text-[var(--theme-text-secondary)] mb-3">
                  Add or manage operational roles available across sign-in gates and profile editors.
                </p>

                {/* Add Role Form */}
                <form onSubmit={handleAddNewRole} className="flex gap-2 mb-4">
                  <input
                    type="text"
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="Enter new role (e.g. Fueling Controller)"
                    className="flex-1 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-sky-500 font-sans"
                  />
                  <button
                    type="submit"
                    disabled={!newRoleName.trim()}
                    className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[var(--theme-on-accent)] font-bold text-xs rounded-lg transition-colors flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Role</span>
                  </button>
                </form>

                {/* Roles Tags List */}
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                  {rolesList.map((r) => (
                    <div
                      key={r}
                      className="px-2.5 py-1 rounded-md bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text)] text-xs flex items-center gap-2 group hover:border-[var(--theme-border)]"
                    >
                      <span>{r}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteRole(r)}
                        className="text-[var(--theme-text-secondary)] hover:text-rose-400 p-0.5 rounded transition-colors"
                        title={`Delete ${r}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Duty Stations Directory */}
            <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-emerald-400 uppercase font-mono tracking-wider flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    Duty Stations & Locations Directory ({stationsList.length})
                  </h4>
                </div>
                <p className="text-[11px] text-[var(--theme-text-secondary)] mb-3">
                  Add or manage physical duty locations, concourses, and control pods.
                </p>

                {/* Add Station Form */}
                <form onSubmit={handleAddNewStation} className="flex gap-2 mb-4">
                  <input
                    type="text"
                    value={newStationName}
                    onChange={(e) => setNewStationName(e.target.value)}
                    placeholder="Enter station (e.g. Concourse D Ops)"
                    className="flex-1 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-emerald-500 font-sans"
                  />
                  <button
                    type="submit"
                    disabled={!newStationName.trim()}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[var(--theme-on-accent)] font-bold text-xs rounded-lg transition-colors flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Station</span>
                  </button>
                </form>

                {/* Stations Tags List */}
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                  {stationsList.map((s) => (
                    <div
                      key={s}
                      className="px-2.5 py-1 rounded-md bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text)] text-xs flex items-center gap-2 group hover:border-[var(--theme-border)]"
                    >
                      <span>{s}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteStation(s)}
                        className="text-[var(--theme-text-secondary)] hover:text-rose-400 p-0.5 rounded transition-colors"
                        title={`Delete ${s}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Directory Reset Footer */}
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleResetDirectories}
              className="text-xs text-[var(--theme-text-secondary)] hover:text-amber-400 underline font-mono flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Roles & Stations Directories to Default DXB Presets
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: STAND <-> GATE MAPPINGS                                            */}
      {/* ========================================================================= */}
      {activeTab === 'mappings' && (
        <div className="p-6 flex flex-col flex-1 gap-4">
          {/* Controls bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-[var(--theme-bg)] p-3 rounded-lg border border-[var(--theme-border)]">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--theme-text-secondary)]" />
                <input
                  type="text"
                  placeholder="Search Stand, Gate, Area..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-mono"
                />
              </div>

              <select
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value as any)}
                className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500 font-mono"
              >
                <option value="ALL">All Areas</option>
                {ARRIVAL_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={handleStartAdd}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[var(--theme-on-warning)] bg-amber-500 hover:bg-amber-400 rounded-lg transition-colors shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              Add New Mapping
            </button>
          </div>

          {/* Add / Edit Form Modal/Drawer Inline */}
          {(isAddingNew || editingItem) && (
            <form
              onSubmit={handleSaveMapping}
              className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in duration-150"
            >
              <div className="flex items-center gap-3 w-full sm:w-auto flex-wrap sm:flex-nowrap">
                <span className="text-xs font-bold text-amber-400 uppercase font-mono tracking-wider">
                  {isAddingNew ? 'Add Stand Mapping' : `Edit Stand ${editingItem?.stand}`}
                </span>
                <input
                  type="text"
                  placeholder="Stand (e.g. C14)"
                  value={formStand}
                  onChange={(e) => setFormStand(e.target.value)}
                  className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1 text-xs text-[var(--theme-text)] font-mono uppercase focus:outline-none focus:border-amber-500 w-28"
                  required
                />
                <span className="text-[var(--theme-text-secondary)] font-mono">↔</span>
                <input
                  type="text"
                  placeholder="Gate (e.g. B14)"
                  value={formGate}
                  onChange={(e) => setFormGate(e.target.value)}
                  className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1 text-xs text-[var(--theme-text)] font-mono uppercase focus:outline-none focus:border-amber-500 w-28"
                  required
                />
                <select
                  value={formArea}
                  onChange={(e) => setFormArea(e.target.value as ArrivalArea)}
                  className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1 text-xs text-[var(--theme-text)] font-mono focus:outline-none focus:border-amber-500"
                >
                  {ARRIVAL_AREAS.map((a) => (
                    <option key={a} value={a}>
                      {a} Area
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="submit"
                  className="flex items-center gap-1 px-3 py-1 text-xs font-bold text-[var(--theme-on-warning)] bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={handleCancelForm}
                  className="px-3 py-1 text-xs font-medium text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Table of mappings */}
          <div className="border border-[var(--theme-border)] rounded-lg overflow-hidden flex-1 bg-[var(--theme-bg)]">
            <div className="overflow-x-auto max-h-[500px]">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-b border-[var(--theme-border)] sticky top-0 z-10 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-4">Arrival Stand</th>
                    <th className="py-2.5 px-4">Mapped Departure Gate</th>
                    <th className="py-2.5 px-4">Terminal Area</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--theme-border)]">
                  {filteredMappings.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-[var(--theme-text-secondary)]">
                        No stand ↔ gate mappings found matching search.
                      </td>
                    </tr>
                  ) : (
                    filteredMappings.map((item, idx) => (
                      <tr key={`${item.id || item.stand}-${idx}`} className="hover:bg-[var(--theme-card)]/60 transition-colors">
                        <td className="py-2 px-4 font-bold text-[var(--theme-text)] flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-amber-400" />
                          <span>{item.stand}</span>
                        </td>
                        <td className="py-2 px-4 text-amber-300 font-bold">{item.gate}</td>
                        <td className="py-2 px-4">
                          <span className="px-2 py-0.5 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] text-[10px]">
                            {item.area} Area
                          </span>
                        </td>
                        <td className="py-2 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleStartEdit(item)}
                              className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] transition-colors cursor-pointer"
                              title={`Edit Stand ${item.stand} Mapping`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(item)}
                              className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                              title={`Delete Stand ${item.stand} Mapping`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: REMOTE STANDS & REMOTE GATES                                       */}
      {/* ========================================================================= */}
      {activeTab === 'remote' && (
        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 flex-1">
          {/* Remote Stands */}
          <div className="bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
                <h3 className="text-xs font-bold text-amber-400 uppercase font-mono tracking-wider flex items-center gap-2">
                  <Radio className="w-4 h-4" />
                  Remote Arrival Stands ({store.remoteArrivalStands.length})
                </h3>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                  Sorted A–Z · Shared Server Config
                </span>
              </div>
              <p className="text-xs text-[var(--theme-text-secondary)] mb-4">
                Flights parking on these stands automatically flag passenger shuttle bussing requirements. Changes persist on the server and synchronize to all users.
              </p>

              {/* Add form */}
              <form onSubmit={handleAddRemoteStand} className="flex gap-2 mb-2">
                <input
                  type="text"
                  placeholder="Stand ID (e.g. C21, E22, S102)"
                  value={newRemoteStand}
                  onChange={(e) => {
                    setNewRemoteStand(e.target.value);
                    if (remoteStandError) setRemoteStandError(null);
                  }}
                  className="flex-1 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] font-mono uppercase focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  disabled={isSavingRemoteStand}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[var(--theme-on-warning)] font-bold text-xs rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {isSavingRemoteStand ? 'Saving...' : 'Add'}
                </button>
              </form>

              {remoteStandError && (
                <div className="mb-3 px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[11px] font-mono flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{remoteStandError}</span>
                </div>
              )}

              {/* List (Alphabetically sorted A-Z) */}
              <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto">
                {store.remoteArrivalStands.map((stand, idx) => (
                  <div
                    key={`${stand}-${idx}`}
                    className="px-2.5 py-1 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text)] text-xs font-mono flex items-center gap-2"
                  >
                    <span>{stand}</span>
                    <button
                      type="button"
                      disabled={isSavingRemoteStand}
                      onClick={() => handleDeleteRemoteStand(stand)}
                      className="text-[var(--theme-text-secondary)] hover:text-rose-400 p-0.5 rounded transition-colors cursor-pointer disabled:opacity-50"
                      title={`Remove ${stand} from remote list`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Audit Trail */}
              {Array.isArray(store.remoteStandAuditLog) && store.remoteStandAuditLog.length > 0 && (
                <div className="mt-4 pt-3 border-t border-[var(--theme-border)]">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] mb-2 flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-amber-400" />
                    <span>Recent Remote Stand Audit Log</span>
                  </div>
                  <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                    {store.remoteStandAuditLog.slice(0, 15).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 text-[10px] font-mono px-2 py-1 rounded bg-[var(--theme-card)]/70 border border-[var(--theme-border)]/70"
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <span
                            className={`px-1.5 py-0.2 rounded font-bold ${
                              entry.action === 'ADD'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}
                          >
                            {entry.action}
                          </span>
                          <span className="font-bold text-[var(--theme-text)]">{entry.stand}</span>
                          <span className="text-[var(--theme-text-secondary)] truncate">
                            by {entry.performedBy}
                          </span>
                        </span>
                        <span className="text-[var(--theme-text-secondary)] shrink-0">
                          {new Date(entry.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Remote Gates */}
          <div className="bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-sky-400 uppercase font-mono tracking-wider flex items-center gap-2">
                  <Radio className="w-4 h-4" />
                  Remote Departure Gates ({store.remoteDepartureGates.length})
                </h3>
              </div>
              <p className="text-xs text-[var(--theme-text-secondary)] mb-4">
                Departure flights boarding from these bus gates trigger ground shuttle dispatch protocols.
              </p>

              {/* Add form */}
              <form onSubmit={handleAddRemoteGate} className="flex gap-2 mb-4">
                <input
                  type="text"
                  placeholder="Gate ID (e.g. D10)"
                  value={newRemoteGate}
                  onChange={(e) => setNewRemoteGate(e.target.value)}
                  className="flex-1 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] font-mono uppercase focus:outline-none focus:border-sky-500"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-[var(--theme-on-warning)] font-bold text-xs rounded-lg transition-colors flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </form>

              {/* List */}
              <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto">
                {store.remoteDepartureGates.map((gate, idx) => (
                  <div
                    key={`${gate}-${idx}`}
                    className="px-2.5 py-1 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text)] text-xs font-mono flex items-center gap-2"
                  >
                    <span>{gate}</span>
                    <button
                      onClick={() => handleDeleteRemoteGate(gate)}
                      className="text-[var(--theme-text-secondary)] hover:text-rose-400 p-0.5 rounded transition-colors"
                      title="Remove from remote list"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: OPERATIONAL PREFERENCES & DISPLAY OPTIONS                          */}
      {/* ========================================================================= */}
      {activeTab === 'operational' && (
        <form onSubmit={handleSaveOperational} className="p-6 space-y-6 flex-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Default Airline Filter */}
            <div className="bg-[var(--theme-bg)] p-4 rounded-xl border border-[var(--theme-border)] flex flex-col justify-between">
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider mb-1">
                  Default Airline Hub Filter
                </label>
                <p className="text-xs text-[var(--theme-text-secondary)] mb-3">
                  Controls the primary carrier grouping active on initial application load.
                </p>
              </div>
              <select
                value={defaultAirline}
                onChange={(e) => setDefaultAirline(e.target.value as AirlineFilter)}
                className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] font-mono focus:outline-none focus:border-amber-500 w-full"
              >
                <option value="EK_FZ">Emirates (EK) & Flydubai (FZ) Only</option>
                <option value="ALL">All Global Airlines (EK, FZ, QR, BA, SV, AI, etc.)</option>
              </select>
            </div>

            {/* Default Shift */}
            <div className="bg-[var(--theme-bg)] p-4 rounded-xl border border-[var(--theme-border)] flex flex-col justify-between">
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider mb-1">
                  Default Operational Shift
                </label>
                <p className="text-xs text-[var(--theme-text-secondary)] mb-3">
                  Automatic time-window filter for airport operations staff.
                </p>
              </div>
              <select
                value={defaultShift}
                onChange={(e) => setDefaultShift(e.target.value as ShiftType)}
                className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] font-mono focus:outline-none focus:border-amber-500 w-full"
              >
                <option value="CURRENT">Automatic Time-Window Filter (Current DXB Shift)</option>
                <option value="MORNING">Morning Shift (05:00 - 17:00) — Hiding Night Flights</option>
                <option value="NIGHT">Night Shift (17:00 - 05:00 +1) — Hiding Daytime Flights</option>
                <option value="ALL">All (24-Hour Full Schedule — Show All Flights)</option>
              </select>
            </div>

            {/* Live Feed Refresh Interval */}
            <div className="bg-[var(--theme-bg)] p-4 rounded-xl border border-[var(--theme-border)] flex flex-col justify-between">
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider mb-1">
                  Feed Sync Rate (Seconds)
                </label>
                <p className="text-xs text-[var(--theme-text-secondary)] mb-3">
                  Interval for fetching live AODB flight status updates from Dubai Airports.
                </p>
              </div>
              <input
                type="number"
                min={30}
                max={300}
                value={refreshInterval}
                onChange={(e) => setRefreshInterval(Number(e.target.value))}
                className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] font-mono focus:outline-none focus:border-amber-500 w-full"
              />
            </div>

            {/* MCT Threshold */}
            <div className="bg-[var(--theme-bg)] p-4 rounded-xl border border-[var(--theme-border)] flex flex-col justify-between">
              <div>
                <label className="block text-xs font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider mb-1">
                  MCT Connection Alert Threshold (Minutes)
                </label>
                <p className="text-xs text-[var(--theme-text-secondary)] mb-3">
                  Inbound flight delays exceeding this threshold trigger high-priority tight connection alerts.
                </p>
              </div>
              <input
                type="number"
                min={15}
                max={180}
                value={mctDelayThreshold}
                onChange={(e) => setMctDelayThreshold(Number(e.target.value))}
                className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-xs text-[var(--theme-text)] font-mono focus:outline-none focus:border-amber-500 w-full"
              />
            </div>
          </div>

          {/* Hide Box / Visibility Controls */}
          <div className="bg-[var(--theme-bg)] p-5 rounded-xl border border-[var(--theme-border)] space-y-4">
            <h3 className="text-xs font-bold text-amber-400 uppercase font-mono tracking-wider flex items-center gap-2">
              <Sliders className="w-4 h-4" />
              Field & Module Visibility Toggles (Hide Box Controls)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <label className="flex items-center gap-2 text-xs text-[var(--theme-text)] cursor-pointer p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showConnectionAlertsModule}
                  onChange={(e) => setShowConnectionAlertsModule(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span>Show MCT Alert Banner</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-[var(--theme-text)] cursor-pointer p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showBaggageBeltField}
                  onChange={(e) => setShowBaggageBeltField(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span>Show Baggage Reclaim Belt</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-[var(--theme-text)] cursor-pointer p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showCodesharesField}
                  onChange={(e) => setShowCodesharesField(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span>Show Codeshare Flights</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-[var(--theme-text)] cursor-pointer p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showStandGateColumn}
                  onChange={(e) => setShowStandGateColumn(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span>Show Stand/Gate Info</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-[var(--theme-text)] cursor-pointer p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showAodbMasterId}
                  onChange={(e) => setShowAodbMasterId(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span>Show AODB Master ID</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-[var(--theme-text)] cursor-pointer p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showAutoPlacardInAocc}
                  onChange={(e) => setShowAutoPlacardInAocc(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)] cursor-pointer"
                />
                <span className="font-semibold text-amber-300">Show Auto Placard Widget in AOCC Overview</span>
              </label>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)] col-span-1 sm:col-span-2">
                <label className="flex items-center gap-2 text-xs text-[var(--theme-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoHideCompleted}
                    onChange={(e) => setAutoHideCompleted(e.target.checked)}
                    className="rounded text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)] cursor-pointer"
                  />
                  <span className="font-bold">Auto-Hide Completed</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--theme-text-secondary)] font-mono">Overdue Threshold:</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={autoHideThreshold}
                    onChange={(e) => setAutoHideThreshold(Number(e.target.value))}
                    className="w-16 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2 py-1 text-xs text-[var(--theme-text)] font-mono text-center"
                  />
                  <span className="text-xs text-amber-400 font-mono font-bold">Minutes (+10m)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Section: Terminal 3 Gate Conflict Indicator Settings */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  Terminal 3 Gate Buffer Conflict Indicator Controls
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                  Enable or hide the visual gate conflict indicator, and edit the conflict buffer time window for Terminal 3 gates.
                </p>
              </div>
              <span className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold border ${
                showGateConflictIndicator
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]'
              }`}>
                {showGateConflictIndicator ? '🔴 Gate Indicator Active' : '⚪ Gate Indicator Hidden'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* 1. Toggle Switch */}
              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-3 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showGateConflictIndicator}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowGateConflictIndicator(checked);
                    StandGateStore.updateOperationalSettings({ showGateConflictIndicator: checked });
                    showStatus(checked ? '✓ Enabled T3 visual gate conflict indicator' : '✓ Hidden T3 visual gate conflict indicator');
                  }}
                  className="w-4 h-4 rounded text-rose-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-bg)] border-[var(--theme-border)] cursor-pointer"
                />
                <div>
                  <span className="font-bold text-[var(--theme-text)] block">Enable Gate Conflict Indicator</span>
                  <span className="text-[10px] text-[var(--theme-text-secondary)]">Show visual warning badges on gate overlaps</span>
                </div>
              </label>

              {/* 2. Buffer Window Minutes */}
              <div className="p-3 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-2">
                <label className="block text-xs font-mono font-bold text-[var(--theme-text-secondary)]">
                  Conflict Buffer Time Window:
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={gateConflictWindowMinutes}
                    onChange={(e) => {
                      const mins = Math.max(5, Math.min(120, Number(e.target.value) || 30));
                      setGateConflictWindowMinutes(mins);
                      StandGateStore.updateOperationalSettings({ gateConflictWindowMinutes: mins });
                    }}
                    className="w-20 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2.5 py-1 text-xs text-[var(--theme-text)] font-mono font-bold text-center"
                  />
                  <span className="text-xs text-amber-400 font-mono font-bold">Minutes</span>
                </div>
                {/* Preset quick buttons */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[15, 30, 45, 60, 90].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setGateConflictWindowMinutes(preset);
                        StandGateStore.updateOperationalSettings({ gateConflictWindowMinutes: preset });
                        showStatus(`✓ Conflict buffer time window set to ${preset} minutes`);
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                        gateConflictWindowMinutes === preset
                          ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                          : 'bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
                      }`}
                    >
                      {preset}m
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Terminal Filter Scope */}
              <div className="p-3 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-2">
                <label className="block text-xs font-mono font-bold text-[var(--theme-text-secondary)]">
                  Terminal Gate Scope:
                </label>
                <select
                  value={gateConflictTerminalOnly}
                  onChange={(e) => {
                    const val = e.target.value as '3' | 'ALL';
                    setGateConflictTerminalOnly(val);
                    StandGateStore.updateOperationalSettings({ gateConflictTerminalOnly: val });
                    showStatus(`✓ Gate conflict scope set to ${val === '3' ? 'Terminal 3 Only' : 'All Terminals'}`);
                  }}
                  className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2.5 py-1 text-xs text-[var(--theme-text)] font-mono font-bold"
                >
                  <option value="3">Terminal 3 Only (Strict T3 Gates)</option>
                  <option value="ALL">All Airport Terminals</option>
                </select>
                <p className="text-[10px] text-[var(--theme-text-secondary)]">
                  Applies strictly to Gate allocations (never stands) in Concourse A, B, and C.
                </p>
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="py-2.5 px-5 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] transition-colors shadow-sm flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            Save Operational Preferences
          </button>
        </form>
      )}

      {/* ========================================================================= */}
      {/* TAB: UX, THEMES, FONTS, FEED BANNERS & COUNTDOWN TIMERS                   */}
      {/* ========================================================================= */}
      {activeTab === 'ux' && (
        <form onSubmit={handleSaveUxSettings} className="p-6 space-y-8 flex-1 overflow-y-auto">
          {/* Mobile App Installation (Android APK & iOS) Card */}
          <div className="bg-[var(--theme-card)] border border-amber-500/40 rounded-xl p-5 shadow-lg space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3.5">
                <img
                  src="/apple-touch-icon.png"
                  alt="DXB OPS Radar Logo"
                  className="w-14 h-14 rounded-2xl border-2 border-amber-400 shadow-md bg-[var(--theme-bg)] object-cover"
                />
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-amber-400" />
                    Mobile Smartphone App (Android APK & iOS)
                  </h3>
                  <p className="text-xs text-[var(--theme-text-secondary)] mt-1 max-w-xl">
                    Install DXB OPS directly to your smartphone home screen and app launcher with this custom radar icon. Operates full-screen like a native app with offline caching and live flight telemetry.
                  </p>
                </div>
              </div>
              <PWAInstallButton className="py-2 px-4 text-xs" />
            </div>
          </div>

          {/* Section 1: Personal Themes & Visual Styles */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                  <Palette className="w-4 h-4 text-amber-400" />
                  Personal DXB OPS Theme (User Preference)
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                  Active personal theme: <strong className="text-amber-400">{personalTheme === 'dxb-dark' ? 'DXB OPS DARK' : 'DXB OPS LIGHT'}</strong> (Saved exclusively to your user profile — never synced or broadcast to other users).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/30 text-[11px] font-mono font-bold">
                  Personal: {personalTheme === 'dxb-dark' ? 'DXB OPS DARK' : 'DXB OPS LIGHT'}
                </span>
              </div>
            </div>

            {/* Dedicated Theme Card Selection */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
              {DXB_OPS_THEMES.map((themeItem) => {
                const isSelected = personalTheme === themeItem.id;
                return (
                  <button
                    key={themeItem.id}
                    type="button"
                    onClick={() => {
                      setPersonalTheme(themeItem.id);
                      showStatus(`✓ Personal theme switched to ${themeItem.name} (this user session only)`);
                    }}
                    className={`p-4 rounded-xl text-left relative overflow-hidden flex flex-col justify-between gap-3 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-2 border-amber-400 bg-amber-500/10 shadow-lg ring-2 ring-amber-400/30'
                        : 'border border-[var(--theme-border)] bg-[var(--theme-card)]/60 hover:bg-[var(--theme-card)]/90 hover:border-[var(--theme-border)]'
                    }`}
                  >
                    <div>
                      {/* Indicator & Title */}
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className={`text-base font-bold ${isSelected ? 'text-amber-400' : 'text-[var(--theme-text-secondary)]'}`}>
                            {isSelected ? '◉' : '◯'}
                          </span>
                          <span className="text-xs font-bold text-[var(--theme-text)] font-sans tracking-tight">
                            {themeItem.name}
                          </span>
                        </div>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />}
                      </div>

                      {/* Tagline */}
                      <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans leading-relaxed">
                        {themeItem.tagline}
                      </p>
                      <p className="text-[10px] text-[var(--theme-text-secondary)] font-sans mt-0.5">
                        {themeItem.styleDesc}
                      </p>
                    </div>

                    {/* Color Swatch Preview Bar */}
                    <div className="pt-2 border-t border-[var(--theme-border)]/80">
                      <div className="h-6 rounded-lg border border-[var(--theme-border)] flex items-center px-2 justify-between" style={{ backgroundColor: themeItem.colors.bg }}>
                        <div className="flex items-center gap-1.5">
                          <div className="w-4 h-3 rounded border" style={{ backgroundColor: themeItem.colors.card, borderColor: themeItem.colors.border }} />
                          <span className="text-[10px] font-mono font-bold" style={{ color: themeItem.colors.text }}>Aa</span>
                        </div>
                        <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: themeItem.colors.accent }} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[var(--theme-border)]/80">
              <div className="text-[11px] text-[var(--theme-text-secondary)] font-mono">
                User-Isolated Theme Mode: Each operator controls their own theme independently via currentUser.preferences.theme.
              </div>
            </div>

            {/* Accent Color Selection */}
            <div className="pt-3 border-t border-[var(--theme-border)]/80 flex items-center justify-between flex-wrap gap-3">
              <div>
                <label className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] uppercase">
                  Primary Accent Highlight Color
                </label>
                <p className="text-[11px] text-[var(--theme-text-secondary)]">Controls active buttons, focus borders, and key operational signals.</p>
              </div>
              <div className="flex items-center gap-2">
                {(['amber', 'emerald', 'sky', 'gold', 'rose', 'violet'] as AppAccentColor[]).map((c) => {
                  const colorMap: Record<AppAccentColor, string> = {
                    amber: 'bg-amber-500',
                    emerald: 'bg-emerald-500',
                    sky: 'bg-sky-500',
                    gold: 'bg-yellow-400',
                    rose: 'bg-rose-500',
                    violet: 'bg-violet-500',
                  };
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAccentColor(c)}
                      className={`w-7 h-7 rounded-full ${colorMap[c]} transition-all cursor-pointer flex items-center justify-center ${
                        accentColor === c ? 'ring-2 ring-[var(--theme-text)] scale-110 shadow-lg' : 'opacity-70 hover:opacity-100'
                      }`}
                      title={`Accent: ${c}`}
                    >
                      {accentColor === c && <Check className="w-3.5 h-3.5 text-[var(--theme-on-warning)] font-bold" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Section 2: Typography & Font Family Presets */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                <Type className="w-4 h-4 text-sky-400" />
                Airport Signage Typography & Font Families
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                Choose optimal font rendering tailored for distance viewing, high-speed scanning, or compact tablets.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Plus Jakarta Sans */}
              <button
                type="button"
                onClick={() => setFontFamily('jakarta')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  fontFamily === 'jakarta'
                    ? 'border-sky-400 bg-[var(--theme-card)] shadow-md ring-2 ring-sky-400/40'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[var(--theme-text)] font-sans">Plus Jakarta Sans</span>
                  {fontFamily === 'jakarta' && <Check className="w-4 h-4 text-sky-400" />}
                </div>
                <p className="text-[11px] text-[var(--theme-text-secondary)] mb-2">Modern Airport Signage (Default)</p>
                <div className="p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[11px] text-[var(--theme-text-secondary)] font-sans">
                  EK202 · DXB A05 · 14:25 GST
                </div>
              </button>

              {/* Inter */}
              <button
                type="button"
                onClick={() => setFontFamily('inter')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  fontFamily === 'inter'
                    ? 'border-sky-400 bg-[var(--theme-card)] shadow-md ring-2 ring-sky-400/40'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[var(--theme-text)] font-sans">Inter</span>
                  {fontFamily === 'inter' && <Check className="w-4 h-4 text-sky-400" />}
                </div>
                <p className="text-[11px] text-[var(--theme-text-secondary)] mb-2">High-Density Operations Interface</p>
                <div className="p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[11px] text-[var(--theme-text-secondary)] font-sans font-medium">
                  EK202 · DXB A05 · 14:25 GST
                </div>
              </button>

              {/* Space Grotesk */}
              <button
                type="button"
                onClick={() => setFontFamily('space')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  fontFamily === 'space'
                    ? 'border-sky-400 bg-[var(--theme-card)] shadow-md ring-2 ring-sky-400/40'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[var(--theme-text)] font-sans">Space Grotesk</span>
                  {fontFamily === 'space' && <Check className="w-4 h-4 text-sky-400" />}
                </div>
                <p className="text-[11px] text-[var(--theme-text-secondary)] mb-2">Aerospace & Telemetry Monospace</p>
                <div className="p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[11px] text-[var(--theme-text-secondary)] font-sans tracking-tight">
                  EK202 · DXB A05 · 14:25 GST
                </div>
              </button>

              {/* IBM Plex Sans */}
              <button
                type="button"
                onClick={() => setFontFamily('plex')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  fontFamily === 'plex'
                    ? 'border-sky-400 bg-[var(--theme-card)] shadow-md ring-2 ring-sky-400/40'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[var(--theme-text)] font-sans">IBM Plex Sans</span>
                  {fontFamily === 'plex' && <Check className="w-4 h-4 text-sky-400" />}
                </div>
                <p className="text-[11px] text-[var(--theme-text-secondary)] mb-2">Industrial Control Center Grade</p>
                <div className="p-2 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[11px] text-[var(--theme-text-secondary)] font-sans">
                  EK202 · DXB A05 · 14:25 GST
                </div>
              </button>
            </div>
          </div>

          {/* Section 3: Interface Display Density */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-400" />
              Table Row Density & Viewport Scaling
            </h3>
            <p className="text-xs text-[var(--theme-text-secondary)]">
              Adjust vertical padding for flight row strips across desktop, tablet, and mobile views.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setDensity('compact')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  density === 'compact'
                    ? 'border-emerald-400 bg-[var(--theme-card)] shadow-md'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--theme-text)]">Compact Density</span>
                  {density === 'compact' && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">Slim rows. Fits 25+ flights per screen view.</p>
              </button>

              <button
                type="button"
                onClick={() => setDensity('comfortable')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  density === 'comfortable'
                    ? 'border-emerald-400 bg-[var(--theme-card)] shadow-md'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--theme-text)]">Comfortable (Standard)</span>
                  {density === 'comfortable' && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">Balanced row height. Optimal for standard laptops.</p>
              </button>

              <button
                type="button"
                onClick={() => setDensity('spacious')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  density === 'spacious'
                    ? 'border-emerald-400 bg-[var(--theme-card)] shadow-md'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--theme-text)]">Spacious Wallboard</span>
                  {density === 'spacious' && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">Large padding. Perfect for wall monitors and touchpads.</p>
              </button>
            </div>
          </div>

          {/* Section 4: Live Feed Broadcast Banner & Advisories */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                  <Bell className="w-4 h-4 text-amber-400" />
                  Live Operations Feed Broadcast Banner
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                  Airside advisories, runway status notices, and weather broadcasts displayed above flight feeds.
                </p>
              </div>
              <label className="flex items-center gap-2 cursor-pointer bg-[var(--theme-card)] px-3 py-1.5 rounded-lg border border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showFeedBanner}
                  onChange={(e) => setShowFeedBanner(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)] cursor-pointer"
                />
                <span className="text-xs font-bold text-[var(--theme-text)] font-mono">Show Feed Banner</span>
              </label>
            </div>

            {/* Banner Mode Selector */}
            <div className="space-y-2">
              <label className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] uppercase">
                Advisory Banner Severity Mode
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { id: 'INFO' as BannerMode, label: 'INFO / NORMAL', color: 'border-emerald-500 text-emerald-300' },
                  { id: 'WEATHER_ALERT' as BannerMode, label: 'WEATHER / METAR', color: 'border-sky-500 text-sky-300' },
                  { id: 'RUNWAY_OPS' as BannerMode, label: 'RUNWAY & AIRSIDE', color: 'border-amber-500 text-amber-300' },
                  { id: 'SECURITY' as BannerMode, label: 'SECURITY DIRECTIVE', color: 'border-purple-500 text-purple-300' },
                  { id: 'CRITICAL' as BannerMode, label: 'CRITICAL ALERT', color: 'border-rose-500 text-rose-300' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setBannerMode(m.id)}
                    className={`py-2 px-2.5 rounded-lg border text-[11px] font-mono font-bold transition-all cursor-pointer text-center truncate ${
                      bannerMode === m.id
                        ? `${m.color} bg-[var(--theme-card)] ring-2 ring-amber-400/30`
                        : 'border-[var(--theme-border)] text-[var(--theme-text-secondary)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Banner Text Input */}
            <div className="space-y-2">
              <label className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] uppercase flex items-center justify-between">
                <span>Advisory Broadcast Text</span>
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-normal">Displayed live across all connected stations</span>
              </label>
              <textarea
                rows={2}
                value={bannerText}
                onChange={(e) => setBannerText(e.target.value)}
                placeholder="Enter live airport operations advisory message..."
                className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-2.5 text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] focus:outline-none focus:border-amber-500 font-mono"
              />
            </div>

            {/* Quick Preset Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[var(--theme-text-secondary)] font-mono text-[10px] uppercase font-bold mr-1">Presets:</span>
              <button
                type="button"
                onClick={() => {
                  setBannerMode('INFO');
                  setBannerText('DXB AOCC OPERATIONAL ADVISORY: All runways & concourses operating under normal schedule. AODB live telemetry active.');
                }}
                className="px-2 py-1 rounded bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] font-mono text-[10px] border border-[var(--theme-border)] cursor-pointer"
              >
                Normal Operations
              </button>
              <button
                type="button"
                onClick={() => {
                  setBannerMode('WEATHER_ALERT');
                  setBannerText('METAR ADVISORY: Low Visibility Procedures (LVP) CAT-II/III in effect for Runways 12L & 30R. Airside speed restrictions enforced.');
                }}
                className="px-2 py-1 rounded bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] text-sky-300 font-mono text-[10px] border border-[var(--theme-border)] cursor-pointer"
              >
                LVP / Fog Advisory
              </button>
              <button
                type="button"
                onClick={() => {
                  setBannerMode('RUNWAY_OPS');
                  setBannerText('AIRSIDE NOTICE: Runway 12R friction calibration underway until 06:30 GST. Single runway operations on 12L.');
                }}
                className="px-2 py-1 rounded bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] text-amber-300 font-mono text-[10px] border border-[var(--theme-border)] cursor-pointer"
              >
                Runway Calibration
              </button>
              <button
                type="button"
                onClick={() => {
                  setBannerMode('CRITICAL');
                  setBannerText('URGENT AOCC DIRECTIVE: Emergency stand reassignment active. Check Stand/Gate matrix for Terminal 3 Concourse B.');
                }}
                className="px-2 py-1 rounded bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] text-rose-300 font-mono text-[10px] border border-[var(--theme-border)] cursor-pointer"
              >
                Critical Alert
              </button>
            </div>

            {/* Marquee Ticker Toggle */}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--theme-border)]/80">
              <div>
                <label className="text-xs font-bold text-[var(--theme-text)] font-mono">Animated Marquee Ticker</label>
                <p className="text-[11px] text-[var(--theme-text-secondary)]">Continuous smooth horizontal ticker animation across the screen header.</p>
              </div>
              <input
                type="checkbox"
                checked={bannerMarquee}
                onChange={(e) => setBannerMarquee(e.target.checked)}
                className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)] w-4 h-4 cursor-pointer"
              />
            </div>
            {/* Duration setting */}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--theme-border)]/80">
              <div>
                <label className="text-xs font-bold text-[var(--theme-text)] font-mono">Broadcast Duration (Minutes)</label>
                <p className="text-[11px] text-[var(--theme-text-secondary)]">Time limit for the active broadcast banner.</p>
              </div>
              <input
                type="number"
                min={1}
                max={120}
                value={bannerDurationMinutes}
                onChange={(e) => setBannerDurationMinutes(Number(e.target.value))}
                className="w-16 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded px-2 py-1 text-xs text-[var(--theme-text)] font-mono"
              />
            </div>
          </div>

          {/* Section 5: Countdown Timers (Arrival & Departure) */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400" />
                Arrival & Departure Live Countdown Timers
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                Customize flight countdown formatting, imminent landing alerts, and urgent threshold highlights.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Relative Format */}
              <button
                type="button"
                onClick={() => setCountdownFormat('relative')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  countdownFormat === 'relative'
                    ? 'border-amber-400 bg-[var(--theme-card)] shadow-md'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--theme-text)]">Relative Time</span>
                  {countdownFormat === 'relative' && <Check className="w-3.5 h-3.5 text-amber-400" />}
                </div>
                <div className="mt-1 text-emerald-400 font-mono text-xs font-bold">-14m / +1h 20m</div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">Clean and standard operational relative time.</p>
              </button>

              {/* ATC Timer */}
              <button
                type="button"
                onClick={() => setCountdownFormat('atc-timer')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  countdownFormat === 'atc-timer'
                    ? 'border-amber-400 bg-[var(--theme-card)] shadow-md'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--theme-text)]">ATC Precision Clock</span>
                  {countdownFormat === 'atc-timer' && <Check className="w-3.5 h-3.5 text-amber-400" />}
                </div>
                <div className="mt-1 text-emerald-400 font-mono text-xs font-bold">T-00:14:00</div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">Stopwatch style mission timer display.</p>
              </button>

              {/* Plain Minutes */}
              <button
                type="button"
                onClick={() => setCountdownFormat('minutes')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  countdownFormat === 'minutes'
                    ? 'border-amber-400 bg-[var(--theme-card)] shadow-md'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--theme-text)]">Minutes Text</span>
                  {countdownFormat === 'minutes' && <Check className="w-3.5 h-3.5 text-amber-400" />}
                </div>
                <div className="mt-1 text-emerald-400 font-mono text-xs font-bold">14 min to touchdown</div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">Descriptive human-readable wording.</p>
              </button>

              {/* Compact */}
              <button
                type="button"
                onClick={() => setCountdownFormat('compact')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  countdownFormat === 'compact'
                    ? 'border-amber-400 bg-[var(--theme-card)] shadow-md'
                    : 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--theme-text)]">Compact Format</span>
                  {countdownFormat === 'compact' && <Check className="w-3.5 h-3.5 text-amber-400" />}
                </div>
                <div className="mt-1 text-emerald-400 font-mono text-xs font-bold">14m / TD</div>
                <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">Ultra-condensed for mobile viewports.</p>
              </button>
            </div>

            {/* Imminent Highlight Threshold & Flash Toggles */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--theme-border)]/80">
              <div className="bg-[var(--theme-card)] p-3.5 rounded-lg border border-[var(--theme-border)] space-y-2">
                <label className="flex items-center justify-between text-xs font-bold text-[var(--theme-text)] cursor-pointer">
                  <span>Highlight Imminent Arrivals</span>
                  <input
                    type="checkbox"
                    checked={highlightImminentArrivals}
                    onChange={(e) => setHighlightImminentArrivals(e.target.checked)}
                    className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)] cursor-pointer"
                  />
                </label>
                <p className="text-[11px] text-[var(--theme-text-secondary)]">
                  Adds an amber highlight indicator to flights arriving within threshold.
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <span className="text-xs font-mono text-[var(--theme-text-secondary)]">Threshold:</span>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={imminentThresholdMinutes}
                    onChange={(e) => setImminentThresholdMinutes(Number(e.target.value))}
                    className="w-20 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded px-2 py-1 text-xs text-[var(--theme-text)] font-mono"
                  />
                  <span className="text-xs font-mono text-[var(--theme-text-secondary)]">Minutes</span>
                </div>
              </div>

              <div className="bg-[var(--theme-card)] p-3.5 rounded-lg border border-[var(--theme-border)] space-y-2">
                <label className="flex items-center justify-between text-xs font-bold text-[var(--theme-text)] cursor-pointer">
                  <span>Urgent Countdown Pulse Flash</span>
                  <input
                    type="checkbox"
                    checked={flashUrgentCountdown}
                    onChange={(e) => setFlashUrgentCountdown(e.target.checked)}
                    className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)] cursor-pointer"
                  />
                </label>
                <p className="text-[11px] text-[var(--theme-text-secondary)]">
                  Subtly animates and flashes red/amber badge when touchdown is imminent (&le; 15 minutes).
                </p>
              </div>
            </div>
          </div>

          {/* Save Action */}
          <div className="pt-2">
            <button
              type="submit"
              className="py-3 px-6 text-xs font-bold rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] transition-all shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer font-sans"
            >
              <Save className="w-4 h-4" />
              <span>Save & Apply UX, Theme, Banner & Countdown Settings</span>
            </button>
          </div>
        </form>
      )}

      {/* ========================================================================= */}
      {/* TAB: APP SRC/COMPONENTS & MODULES REGISTRY                                */}
      {/* ========================================================================= */}
      {activeTab === 'components' && (
        <div className="p-6 space-y-8 flex-1 overflow-y-auto">
          {/* Section 1: Overview */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-2">
            <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-400" />
              DXB AOCC App Architecture & Components Directory
            </h3>
            <p className="text-xs text-[var(--theme-text-secondary)]">
              Inspect all 17+ components from <code className="text-amber-400 font-mono">src/components/*</code>, configure operational visibility toggles, or register new extensible modules for future operations features.
            </p>
          </div>



          {/* Section 2: Core Module Visibility Toggles */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-4">
            <h4 className="text-xs font-bold text-amber-400 uppercase font-mono tracking-wider flex items-center gap-2">
              <Sliders className="w-4 h-4" />
              Operational Module Visibility Controls
            </h4>
            <p className="text-xs text-[var(--theme-text-secondary)]">
              Toggle complete functional panels on or off across the operations screen.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showArrivalsPanel}
                  onChange={(e) => setShowArrivalsPanel(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Arrivals Live Feed Panel</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showDeparturesPanel}
                  onChange={(e) => setShowDeparturesPanel(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Departures Live Feed Panel</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showConnectionAlertsModule}
                  onChange={(e) => setShowConnectionAlertsModule(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Connection MCT Alerts Center</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showQuickMapButtons}
                  onChange={(e) => setShowQuickMapButtons(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Quick Stand / Gate Map Buttons</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showDutyShiftClocks}
                  onChange={(e) => setShowDutyShiftClocks(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Duty Shift Clocks & Timers</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showAodbAutoSync}
                  onChange={(e) => setShowAodbAutoSync(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">AODB Auto-Sync Telemetry</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showCounters}
                  onChange={(e) => setShowCounters(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Filter Bar Flight Statistics Counters</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={soundAlertsEnabled}
                  onChange={(e) => setSoundAlertsEnabled(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Chat & Alert Sound Notifications</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showBaggageBeltField}
                  onChange={(e) => setShowBaggageBeltField(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Baggage Reclaim Belt Column</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showCodesharesField}
                  onChange={(e) => setShowCodesharesField(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Codeshare Flights Sub-Row</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showStandGateColumn}
                  onChange={(e) => setShowStandGateColumn(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">Aircraft Parking Stand Column</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--theme-text)] cursor-pointer p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] hover:border-[var(--theme-border)]">
                <input
                  type="checkbox"
                  checked={showAodbMasterId}
                  onChange={(e) => setShowAodbMasterId(e.target.checked)}
                  className="rounded text-amber-500 focus:ring-0 bg-[var(--theme-bg)] border-[var(--theme-border)]"
                />
                <span className="font-semibold">AODB Master Unique ID Key</span>
              </label>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleSaveComponents}
                className="py-2 px-4 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-on-accent)] transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Module Visibility Settings</span>
              </button>
            </div>
          </div>

          {/* Section 3: Registered Components & Modules List */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h4 className="text-xs font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                  <FileCode className="w-4 h-4 text-sky-400" />
                  Source Components Manifest (src/components)
                </h4>
                <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                  Comprehensive listing of all active application frontend modules.
                </p>
              </div>
              <span className="text-xs text-[var(--theme-text-secondary)] font-mono bg-[var(--theme-card)] px-2.5 py-1 rounded border border-[var(--theme-border)]">
                Total Modules: 17 Core System
              </span>
            </div>

            <div className="divide-y divide-[var(--theme-border)] border border-[var(--theme-border)] rounded-lg overflow-hidden">
              {[
                { name: 'Header', path: 'src/components/Header.tsx', role: 'Top AOCC Bar, UTC/GST Clocks, Shifts & Integrated Chat Trigger', type: 'Core Navigation' },
                { name: 'FilterBar', path: 'src/components/FilterBar.tsx', role: 'Top Mobile Search Box, Shift Windows, Airline Groupings, Terminals & Hide Arrived/Departed', type: 'Controls' },
                { name: 'ArrivalsPanel', path: 'src/components/ArrivalsPanel.tsx', role: 'Inbound AODB flights, Arrival Areas (Alpha/Golf/H1/Juliet/Charlie/Remote), Live Countdowns', type: 'Feed Display' },
                { name: 'DeparturesPanel', path: 'src/components/DeparturesPanel.tsx', role: 'Outbound AODB flights, Concourse filters, Boarding statuses, Gate mappings', type: 'Feed Display' },
                { name: 'ConnectionAlertsPanel', path: 'src/components/ConnectionAlertsPanel.tsx', role: 'Minimum Connecting Time (MCT) breach detection & tight transfer warning radar', type: 'Intelligence' },
                { name: 'FeedBroadcastBanner', path: 'src/components/FeedBroadcastBanner.tsx', role: 'Live operational advisory banner with 5 severity modes & marquee ticker', type: 'Alerts' },
                { name: 'ChatDrawer', path: 'src/components/ChatDrawer.tsx', role: 'DXB OPS Comms slide-over drawer, desktop resize handles & mobile full overlay', type: 'Communications' },
                { name: 'ChatView', path: 'src/components/ChatView.tsx', role: 'Full-tab operational team chat, channels #general, #arrivals, #ground, #emergency', type: 'Communications' },
                { name: 'OperatorJoinGate', path: 'src/components/OperatorJoinGate.tsx', role: 'Operator Name / Mobile or EXT. login gate with 6-digit sync PIN verification', type: 'Authentication' },
                { name: 'OperatorQrSyncModal', path: 'src/components/OperatorQrSyncModal.tsx', role: 'Cross-device QR Code scanner & 6-digit PIN generator for mobile sync', type: 'Modal' },
                { name: 'QuickMapModal', path: 'src/components/QuickMapModal.tsx', role: 'Aerodrome visual concourse locator for parking stands and boarding gates', type: 'Modal' },
                { name: 'FlightDetailsModal', path: 'src/components/FlightDetailsModal.tsx', role: 'Deep AODB flight record inspection, baggage carousels, codeshares & timeline', type: 'Modal' },
                { name: 'SettingsPanel', path: 'src/components/SettingsPanel.tsx', role: 'Master operational control manager, mappings, directories, UX & components', type: 'Settings' },
                { name: 'WhosOnlinePanel', path: 'src/components/WhosOnlinePanel.tsx', role: 'Active airport personnel roster, duty stations & online presence', type: 'Presence' },
                { name: 'AdminAuthModal', path: 'src/components/AdminAuthModal.tsx', role: 'Master administrative authorization security modal for config alterations', type: 'Security' },
                { name: 'EmptyOrUnavailable', path: 'src/components/EmptyOrUnavailable.tsx', role: 'Resilient offline, empty-result & network fallback view', type: 'Utility' },
                { name: 'ErrorBoundary', path: 'src/components/ErrorBoundary.tsx', role: 'Global fault-tolerant React error boundary safeguarding critical views', type: 'Utility' },
              ].map((c) => (
                <div key={c.name} className="p-3 bg-[var(--theme-bg)]/60 hover:bg-[var(--theme-card)]/60 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--theme-text)] font-mono">{c.name}</span>
                      <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono bg-[var(--theme-card)] px-1.5 py-0.5 rounded border border-[var(--theme-border)]">
                        {c.path}
                      </span>
                      <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/30">
                        {c.type}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--theme-text-secondary)] mt-0.5 truncate">{c.role}</p>
                  </div>
                  <span className="text-[10px] text-emerald-400 font-mono font-bold bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded self-start sm:self-auto shrink-0">
                    ✓ ACTIVE
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Section 4: Extensible Custom Modules Registry (Add More Later) */}
          <div className="bg-[var(--theme-bg)]/80 border border-[var(--theme-border)] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h4 className="text-xs font-bold text-[var(--theme-text)] uppercase font-mono tracking-wider flex items-center gap-2">
                  <Plus className="w-4 h-4 text-emerald-400" />
                  Extensible Airport Modules Registry
                </h4>
                <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                  Add and register future ground telemetry components, radar plugins, and custom airport tools.
                </p>
              </div>
              <span className="text-xs text-amber-400 font-mono bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded">
                {customModules.length} Custom Registered
              </span>
            </div>

            {/* Registered list */}
            <div className="space-y-2">
              {customModules.map((mod) => (
                <div
                  key={mod.id}
                  className="p-3.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-[var(--theme-text)] font-sans">{mod.name}</span>
                      <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] bg-[var(--theme-bg)] px-2 py-0.5 rounded border border-[var(--theme-border)]">
                        {mod.path}
                      </span>
                      <span
                        className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                          mod.enabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]'
                        }`}
                      >
                        {mod.enabled ? 'ENABLED' : 'DISABLED'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--theme-text-secondary)] mt-1">{mod.description}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleCustomModule(mod.id)}
                      className={`px-2.5 py-1 text-xs font-mono font-bold rounded-lg border transition-colors cursor-pointer ${
                        mod.enabled
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
                          : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      {mod.enabled ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomModule(mod.id)}
                      className="p-1.5 text-[var(--theme-text-secondary)] hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition-colors cursor-pointer"
                      title="Remove module"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Add New Custom Module Form */}
            <form onSubmit={handleAddCustomModule} className="p-4 bg-[var(--theme-card)]/60 border border-[var(--theme-border)] rounded-xl space-y-3">
              <h5 className="text-xs font-bold text-[var(--theme-text)] font-mono uppercase flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Register New Component / Extension Module</span>
              </h5>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1">Module Name</label>
                  <input
                    type="text"
                    value={newModuleName}
                    onChange={(e) => setNewModuleName(e.target.value)}
                    placeholder="e.g. De-Icing Fleet Coordinator"
                    className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-sans"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1">Component Source Path</label>
                  <input
                    type="text"
                    value={newModulePath}
                    onChange={(e) => setNewModulePath(e.target.value)}
                    placeholder="e.g. src/components/DeIcingCoordinator.tsx"
                    className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1">Module Description / Operational Purpose</label>
                <input
                  type="text"
                  value={newModuleDesc}
                  onChange={(e) => setNewModuleDesc(e.target.value)}
                  placeholder="e.g. Real-time de-icing pad status, fluid temperature, and truck queue."
                  className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-sans"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={!newModuleName.trim() || !newModulePath.trim()}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[var(--theme-on-warning)] text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-sans"
                >
                  <Plus className="w-3.5 h-3.5 font-bold" />
                  <span>+ Register Component</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: BACKUP, EXPORT & IMPORT                                              */}
      {/* ========================================================================= */}
      {activeTab === 'backup' && (
        <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1">
          {/* Export */}
          <div className="p-5 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text)] flex items-center gap-2">
                <Download className="w-4 h-4 text-amber-400" />
                Export Airport Stand & Gate Mappings
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] mt-2">
                Download a complete JSON snapshot containing all 67+ official and custom stand ↔ gate allocations, remote stands, and operational preferences.
              </p>
            </div>
            <button
              onClick={handleExport}
              className="py-2.5 px-4 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] transition-colors shadow-sm flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Download Config JSON
            </button>
          </div>

          {/* Import */}
          <div className="p-5 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl flex flex-col gap-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text)] flex items-center gap-2">
                <Upload className="w-4 h-4 text-sky-400" />
                Import Configuration Snapshot
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] mt-1">
                Paste valid airport configuration JSON to restore or sync team mappings.
              </p>
            </div>
            <textarea
              rows={4}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder="Paste valid JSON configuration here..."
              className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-3 text-xs text-[var(--theme-text)] placeholder-slate-500 focus:outline-none focus:border-amber-500 font-mono scrollbar-thin"
            />
            <button
              onClick={handleImport}
              className="py-2 px-4 text-xs font-bold rounded-lg bg-sky-600 hover:bg-sky-500 text-[var(--theme-text)] transition-colors flex items-center justify-center gap-2 self-start"
            >
              <Upload className="w-4 h-4" />
              Apply Imported Configuration
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: DXB OPS DEVELOPER MODE - SELF-DIAGNOSING SYSTEM                      */}
      {/* ========================================================================= */}
      {activeTab === 'developer_diagnostics' && (
        <div className="h-[760px] flex flex-col overflow-hidden border border-[var(--theme-border)] rounded-b-xl">
          <DxbOpsDeveloperCenter />
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: THEME AUDITOR & ARCHITECTURE SYSTEM                                  */}
      {/* ========================================================================= */}
      {activeTab === 'theme_auditor' && (
        <div className="p-6 flex-1 overflow-y-auto">
          <ThemeAuditor />
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: THEME COMPLIANCE CENTER                                              */}
      {/* ========================================================================= */}
      {activeTab === 'theme_compliance' && (
        <div className="p-6 flex-1 overflow-y-auto">
          <ThemeComplianceCenter />
        </div>
      )}

      {/* Admin Authorization Modal Prompt */}
      <AdminAuthModal
        isOpen={authModal.isOpen}
        onClose={() => setAuthModal({ isOpen: false })}
        onSuccess={() => {
          if (authModal.pendingAction) {
            authModal.pendingAction();
          }
        }}
        actionTitle={authModal.title}
        actionDescription={authModal.description}
      />


    </div>
  );
};
