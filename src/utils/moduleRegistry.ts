/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ViewTab } from '../types/flight';
import { ToolDefinition } from '../types/placard';
import {
  ToolRegistry,
  PAGING_PLACARD_TOOL_ID,
  ACTION_PLAN_TOOL_ID,
  ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
  OPERATIONS_FOLLOW_UP_TOOL_ID,
  DXB_OPS_DEVELOPER_TOOL_ID,
  DESIGN_MD_STUDIO_TOOL_ID,
  GOOGLE_EXCEL_TOOL_ID,
  NOTEBOOK_TEXT_TOOL_ID,
} from '../components/floating/ToolRegistry';

export type DxbModuleKind = 'floating' | 'navigation' | 'modal' | 'overlay';
export type DxbModuleCategory = 'Tools' | 'Operations' | 'Live Feed' | 'System';

export interface DxbModuleDefinition {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  iconName: string;
  accentStyle: 'amber' | 'emerald' | 'sky' | 'cyan' | 'purple' | 'rose';
  category: DxbModuleCategory;
  kind: DxbModuleKind;
  toolId?: string;
  targetTab?: ViewTab;
  defaultShortcut?: string;
  defaultFavorite?: boolean;
  enabled: boolean;
}

const CORE_MODULES: DxbModuleDefinition[] = [
  {
    id: PAGING_PLACARD_TOOL_ID,
    title: 'Paging Placard',
    subtitle: 'Custom Drag & Arrange',
    description: 'AOCC High-Visibility Paging Placard for passenger intercepts, connections, and gate transfers.',
    iconName: 'IdCard',
    accentStyle: 'amber',
    category: 'Tools',
    kind: 'floating',
    toolId: PAGING_PLACARD_TOOL_ID,
    defaultShortcut: 'ALT+1',
    defaultFavorite: true,
    enabled: true,
  },
  {
    id: ACTION_PLAN_TOOL_ID,
    title: 'Action Plan',
    subtitle: 'Passenger Source & Lifecycle',
    description: 'AOCC Action Plan manifests, connection lifecycle audits, and inbound-outbound matching.',
    iconName: 'FileSpreadsheet',
    accentStyle: 'emerald',
    category: 'Operations',
    kind: 'floating',
    toolId: ACTION_PLAN_TOOL_ID,
    defaultShortcut: 'ALT+2',
    defaultFavorite: true,
    enabled: true,
  },
  {
    id: ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
    title: 'ITT Bus to Teams Converter',
    subtitle: 'MACS TI/ALL & Action Plan',
    description: 'Convert MACS TI/ALL reports or Action Plan connections into Teams messages for A, B, C, and Echo gates.',
    iconName: 'Bus',
    accentStyle: 'sky',
    category: 'Operations',
    kind: 'floating',
    toolId: ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
    defaultShortcut: 'ALT+3',
    defaultFavorite: true,
    enabled: true,
  },
  {
    id: GOOGLE_EXCEL_TOOL_ID,
    title: 'Excel',
    subtitle: 'Spreadsheets & Live Flight Sheet',
    description: 'Interactive spreadsheet with =SUM/=AVERAGE formulas, multi-sheet tabs, CSV export, and AODB sync.',
    iconName: 'FileSpreadsheet',
    accentStyle: 'emerald',
    category: 'Tools',
    kind: 'floating',
    toolId: GOOGLE_EXCEL_TOOL_ID,
    defaultShortcut: 'ALT+5',
    defaultFavorite: true,
    enabled: true,
  },
  {
    id: NOTEBOOK_TEXT_TOOL_ID,
    title: 'Notebook.text',
    subtitle: 'Plain Text (.txt) Shift Notes',
    description: 'Multi-note .txt notepad with GST timestamps, find/replace, word wrap, and .txt import/export.',
    iconName: 'FileText',
    accentStyle: 'sky',
    category: 'Tools',
    kind: 'floating',
    toolId: NOTEBOOK_TEXT_TOOL_ID,
    defaultShortcut: 'ALT+6',
    defaultFavorite: true,
    enabled: true,
  },
  {
    id: OPERATIONS_FOLLOW_UP_TOOL_ID,
    title: 'Operations Follow-Up & ECC',
    subtitle: 'ECC Health & Telex Audit',
    description: 'Operational source management layer with ECC Health Dashboard, TI Data, and Validation Reports.',
    iconName: 'Layers',
    accentStyle: 'emerald',
    category: 'Operations',
    kind: 'floating',
    toolId: OPERATIONS_FOLLOW_UP_TOOL_ID,
    enabled: true,
  },
  {
    id: 'quick_map',
    title: 'Aerodrome Quick Map',
    subtitle: 'Stand & Gate Locator',
    description: 'Instant DXB aerodrome stand, apron area, and terminal gate lookup map.',
    iconName: 'MapPin',
    accentStyle: 'cyan',
    category: 'Tools',
    kind: 'modal',
    enabled: true,
  },
  {
    id: 'pip',
    title: 'Picture-in-Picture Feed',
    subtitle: 'Always-on-top live stream',
    description: 'Compact floating live feed monitor for arrivals, departures, alerts, and chat.',
    iconName: 'Maximize2',
    accentStyle: 'purple',
    category: 'Live Feed',
    kind: 'overlay',
    enabled: true,
  },
  {
    id: 'nav_overview',
    title: 'AOCC Overview',
    subtitle: 'Combined Arrivals & Departures',
    description: 'Switch main view to unified AOCC overview dashboard.',
    iconName: 'LayoutGrid',
    accentStyle: 'amber',
    category: 'Live Feed',
    kind: 'navigation',
    targetTab: 'all',
    enabled: true,
  },
  {
    id: 'nav_arrivals',
    title: 'Arrivals Feed',
    subtitle: 'Inbound Apron Multi-Area Feed',
    description: 'Monitor live DXB arriving flights across Alpha, Charlie, Golf, H1, Juliet, and Remote.',
    iconName: 'PlaneLanding',
    accentStyle: 'emerald',
    category: 'Live Feed',
    kind: 'navigation',
    targetTab: 'arrivals',
    enabled: true,
  },
  {
    id: 'nav_departures',
    title: 'Departures Feed',
    subtitle: 'Outbound Gate & Stand Feed',
    description: 'Monitor live DXB departing flights, ETD countdowns, and gate conflicts.',
    iconName: 'PlaneTakeoff',
    accentStyle: 'sky',
    category: 'Live Feed',
    kind: 'navigation',
    targetTab: 'departures',
    enabled: true,
  },
  {
    id: 'nav_alerts',
    title: 'Connection Alert Center',
    subtitle: 'MCT & Critical Transfers',
    description: 'Track tight connections, misconnects, and critical minimum connecting time alerts.',
    iconName: 'Bell',
    accentStyle: 'rose',
    category: 'Live Feed',
    kind: 'navigation',
    targetTab: 'alerts',
    enabled: true,
  },
  {
    id: 'nav_chat',
    title: 'AOCC Communications',
    subtitle: 'Live Team Channels & DMs',
    description: 'Open full AOCC team chat communications and operational broadcasts.',
    iconName: 'MessageSquare',
    accentStyle: 'purple',
    category: 'Operations',
    kind: 'navigation',
    targetTab: 'chat',
    enabled: true,
  },
  {
    id: 'nav_settings',
    title: 'Control Settings',
    subtitle: 'Station & Feed Preferences',
    description: 'Configure shift filters, stand/gate mappings, theme, and broadcast banner settings.',
    iconName: 'Sliders',
    accentStyle: 'cyan',
    category: 'System',
    kind: 'navigation',
    targetTab: 'settings',
    enabled: true,
  },
  {
    id: DXB_OPS_DEVELOPER_TOOL_ID,
    title: 'DXB OPS Developer Center',
    subtitle: 'QA Auditor & Diagnostics',
    description: 'Developer QA Auditor, Self-Diagnosing System, Theme Compliance, and Bug Logs.',
    iconName: 'Cpu',
    accentStyle: 'amber',
    category: 'System',
    kind: 'floating',
    toolId: DXB_OPS_DEVELOPER_TOOL_ID,
    enabled: true,
  },
];

type ModuleRegistryListener = () => void;

class ModuleRegistryService {
  private customModules = new Map<string, DxbModuleDefinition>();
  private listeners = new Set<ModuleRegistryListener>();

  constructor() {
    CORE_MODULES.forEach((mod) => {
      this.customModules.set(mod.id, mod);
    });

    // Sync dynamically whenever new tools are added to ToolRegistry
    ToolRegistry.subscribe(() => {
      this.notify();
    });
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  public registerModule(def: DxbModuleDefinition): void {
    this.customModules.set(def.id, def);
    this.notify();
  }

  public unregisterModule(id: string): void {
    this.customModules.delete(id);
    this.notify();
  }

  public getModule(id: string): DxbModuleDefinition | undefined {
    const all = this.getAllModules();
    return all.find((m) => m.id === id);
  }

  /**
   * Returns all modules dynamically combining core DXB OPS modules,
   * custom registered modules, and any future tools added via ToolRegistry.
   */
  public getAllModules(options?: { includeDisabled?: boolean }): DxbModuleDefinition[] {
    const map = new Map<string, DxbModuleDefinition>(this.customModules);

    // Automatically discover any future floating tools registered in ToolRegistry
    ToolRegistry.getAllTools().forEach((tool: ToolDefinition) => {
      if (!map.has(tool.id)) {
        map.set(tool.id, {
          id: tool.id,
          title: tool.title,
          subtitle: 'Registered Floating Module',
          description: tool.description || `${tool.title} floating workspace module.`,
          iconName: tool.iconName || 'Layers',
          accentStyle: 'amber',
          category: 'Tools',
          kind: 'floating',
          toolId: tool.id,
          enabled: tool.enabled !== false,
        });
      }
    });

    const list = Array.from(map.values());
    if (options?.includeDisabled) return list;
    return list.filter((m) => m.enabled !== false);
  }

  public searchModules(query: string, options?: { includeDisabled?: boolean }): DxbModuleDefinition[] {
    const all = this.getAllModules(options);
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.subtitle.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.defaultShortcut && m.defaultShortcut.toLowerCase().includes(q))
    );
  }

  public subscribe(listener: ModuleRegistryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const ModuleRegistry = new ModuleRegistryService();
