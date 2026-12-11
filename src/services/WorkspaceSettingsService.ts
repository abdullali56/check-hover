/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  FloatingWorkspaceSettings,
  PlacardStylingSettings,
  DEFAULT_PLACARD_STYLING,
  SavedArrangement,
  PlacardType,
} from '../types/placard';
import {
  PAGING_PLACARD_TOOL_ID,
  ACTION_PLAN_TOOL_ID,
  ITT_BUS_TOOL_ID,
  ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
  DXB_OPS_DEVELOPER_TOOL_ID,
  OPERATIONS_FOLLOW_UP_TOOL_ID,
  DESIGN_MD_STUDIO_TOOL_ID,
  GOOGLE_EXCEL_TOOL_ID,
  NOTEBOOK_TEXT_TOOL_ID,
} from '../components/floating/ToolRegistry';
import { broadcastPlacardStylingChanged } from '../utils/liveFlightsStore';

const SETTINGS_STORAGE_KEY = 'dxb_floating_workspace_settings_v2';
const PLACARD_LAYOUT_KEY = 'dxb_placard_saved_layout_v2';

export const DEFAULT_WORKSPACE_SETTINGS: FloatingWorkspaceSettings = {
  toolOrder: [
    PAGING_PLACARD_TOOL_ID,
    ACTION_PLAN_TOOL_ID,
    ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
    GOOGLE_EXCEL_TOOL_ID,
    NOTEBOOK_TEXT_TOOL_ID,
    OPERATIONS_FOLLOW_UP_TOOL_ID,
    DESIGN_MD_STUDIO_TOOL_ID,
    'quick_map',
    'pip',
  ],
  enabledTools: {
    [PAGING_PLACARD_TOOL_ID]: true,
    [ACTION_PLAN_TOOL_ID]: true,
    [ITT_BUS_TEAMS_CONVERTER_TOOL_ID]: true,
    [GOOGLE_EXCEL_TOOL_ID]: true,
    [NOTEBOOK_TEXT_TOOL_ID]: true,
    [OPERATIONS_FOLLOW_UP_TOOL_ID]: true,
    [DESIGN_MD_STUDIO_TOOL_ID]: true,
    [DXB_OPS_DEVELOPER_TOOL_ID]: true,
    quick_map: true,
    pip: true,
  },
  hideFromTopHeader: true,
  hideFromMobileView: false,
  placardCompactMode: false,
  autoGateSyncEnabled: false, // Default OFF per critical user requirement
};

export class WorkspaceSettingsService {
  public static loadSettings(): FloatingWorkspaceSettings {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_WORKSPACE_SETTINGS };
    }
    try {
      const stored = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        const rawOrder: string[] = Array.isArray(parsed.toolOrder)
          ? parsed.toolOrder
          : DEFAULT_WORKSPACE_SETTINGS.toolOrder;
        const migratedOrder = rawOrder.map((id) =>
          id === ITT_BUS_TOOL_ID ? ITT_BUS_TEAMS_CONVERTER_TOOL_ID : id
        );
        // Append any newly added default tools missing from older saved order
        const mergedOrder = Array.from(
          new Set([...migratedOrder, ...DEFAULT_WORKSPACE_SETTINGS.toolOrder])
        );
        const rawEnabled = { ...(parsed.enabledTools || {}) };
        if (ITT_BUS_TOOL_ID in rawEnabled) {
          if (!(ITT_BUS_TEAMS_CONVERTER_TOOL_ID in rawEnabled)) {
            rawEnabled[ITT_BUS_TEAMS_CONVERTER_TOOL_ID] = rawEnabled[ITT_BUS_TOOL_ID];
          }
          delete rawEnabled[ITT_BUS_TOOL_ID];
        }
        return {
          ...DEFAULT_WORKSPACE_SETTINGS,
          ...parsed,
          toolOrder: mergedOrder,
          hideFromTopHeader: parsed.hideFromTopHeader ?? true,
          hideFromMobileView: parsed.hideFromMobileView === true ? false : Boolean(parsed.hideFromMobileView),
          enabledTools: {
            ...DEFAULT_WORKSPACE_SETTINGS.enabledTools,
            ...rawEnabled,
          },
        };
      }
    } catch (e) {
      console.warn('Failed to load workspace settings from localStorage', e);
    }
    return { ...DEFAULT_WORKSPACE_SETTINGS };
  }

  public static saveSettings(settings: FloatingWorkspaceSettings): void {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
      console.warn('Failed to save workspace settings to localStorage', e);
    }
  }

  public static isAutoGateSyncEnabled(): boolean {
    const settings = this.loadSettings();
    return settings.autoGateSyncEnabled ?? false;
  }

  public static setAutoGateSyncEnabled(enabled: boolean): void {
    const settings = this.loadSettings();
    settings.autoGateSyncEnabled = enabled;
    this.saveSettings(settings);
  }

  public static resetSettings(): FloatingWorkspaceSettings {
    try {
      localStorage.removeItem(SETTINGS_STORAGE_KEY);
    } catch (e) {
      console.warn('Failed to reset workspace settings', e);
    }
    return { ...DEFAULT_WORKSPACE_SETTINGS };
  }

  public static savePlacardLayout(flights: any[]): void {
    try {
      localStorage.setItem(PLACARD_LAYOUT_KEY, JSON.stringify(flights));
    } catch (e) {
      console.warn('Failed to save placard layout', e);
    }
  }

  public static loadPlacardLayout(): any[] | null {
    try {
      const stored = localStorage.getItem(PLACARD_LAYOUT_KEY);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch (e) {
      console.warn('Failed to load placard layout', e);
    }
    return null;
  }

  public static savePlacardActiveState(state: {
    inboundFlight: string;
    placardType: PlacardType;
    remarks: string;
    notes?: string;
    headerTitle?: string;
    flights: any[];
    currentMode: string;
  }): void {
    try {
      localStorage.setItem('dxb_placard_active_state_v1', JSON.stringify(state));
      if (state.flights && Array.isArray(state.flights)) {
        this.savePlacardLayout(state.flights);
      }
    } catch (e) {
      console.warn('Failed to save placard active state', e);
    }
  }

  public static loadPlacardActiveState(): {
    inboundFlight: string;
    placardType: PlacardType;
    remarks: string;
    notes?: string;
    headerTitle?: string;
    flights: any[];
    currentMode: string;
  } | null {
    try {
      const stored = localStorage.getItem('dxb_placard_active_state_v1');
      if (stored) {
        return JSON.parse(stored);
      }
    } catch (e) {
      console.warn('Failed to load placard active state', e);
    }
    return null;
  }

  private static cachedSavedArrangementsRaw: string | null | undefined = undefined;
  private static cachedSavedArrangementsParsed: SavedArrangement[] | null = null;

  public static saveSavedArrangements(arrangements: SavedArrangement[]): void {
    try {
      const serialized = JSON.stringify(arrangements);
      localStorage.setItem('dxb_placard_saved_arrangements_v1', serialized);
      this.cachedSavedArrangementsRaw = serialized;
      this.cachedSavedArrangementsParsed = arrangements;
    } catch (e) {
      this.cachedSavedArrangementsRaw = undefined;
      this.cachedSavedArrangementsParsed = null;
      console.warn('Failed to save arrangements', e);
    }
  }

  public static loadSavedArrangements(): SavedArrangement[] {
    try {
      const stored = localStorage.getItem('dxb_placard_saved_arrangements_v1');
      if (stored) {
        if (stored === this.cachedSavedArrangementsRaw && this.cachedSavedArrangementsParsed) {
          return this.cachedSavedArrangementsParsed;
        }
        const parsed = JSON.parse(stored);
        this.cachedSavedArrangementsRaw = stored;
        this.cachedSavedArrangementsParsed = parsed;
        return parsed;
      }
    } catch (e) {
      console.warn('Failed to load arrangements', e);
    }
    const legacy = this.loadPlacardLayout();
    if (legacy && Array.isArray(legacy) && legacy.length > 0) {
      return [
        {
          id: 'default-saved',
          name: 'Saved Arrangement 1',
          placardType: 'CONNECTIONS',
          flights: legacy,
          updatedAt: Date.now(),
        },
      ];
    }
    return [];
  }

  public static addSavedArrangement(
    flights: any[],
    placardType: PlacardType,
    inboundFlight?: string,
    customName?: string
  ): SavedArrangement[] {
    const current = this.loadSavedArrangements();
    let generatedName = customName;
    if (!generatedName) {
      const ib = inboundFlight ? inboundFlight.replace(/^[A-Z\/\s]+/i, '').trim() : '';
      const ibStr = ib ? `I/B EK${ib}` : 'Arrangement';
      const destCodes = flights
        .map((f) => (f.destinationCode ? f.destinationCode.toUpperCase() : ''))
        .filter(Boolean)
        .join(', ');

      generatedName = destCodes ? `${ibStr} TO ${destCodes}` : `${ibStr} (${flights.length} flights)`;
    }

    const newArr: SavedArrangement = {
      id: 'arr-' + Date.now(),
      name: generatedName,
      flights,
      placardType,
      stylingSettings: this.loadPlacardStyling(),
      updatedAt: Date.now(),
    };
    const updated = [newArr, ...current.filter((a) => a.name !== generatedName)].slice(0, 6);
    this.saveSavedArrangements(updated);
    this.savePlacardLayout(flights);
    return updated;
  }

  public static savePlacardStyling(settings: PlacardStylingSettings): void {
    try {
      localStorage.setItem('dxb_placard_styling_settings_v1', JSON.stringify(settings));
      broadcastPlacardStylingChanged(settings);
    } catch (e) {
      console.warn('Failed to save placard styling settings', e);
    }
  }

  public static loadPlacardStyling(): PlacardStylingSettings {
    try {
      const stored = localStorage.getItem('dxb_placard_styling_settings_v1');
      if (stored) {
        const parsed = JSON.parse(stored);
        // Default front page to 0° view in Windows PC system preview; rotate back page 180° by default
        const rotateFront180 = parsed?.rotateFrontPage180 === true && parsed?.userExplicitlyEnabled180 === true;
        const rotateBack180 = parsed?.rotateBackPage180 !== false;
        return {
          ...DEFAULT_PLACARD_STYLING,
          ...parsed,
          rotateFrontPage180: rotateFront180,
          rotateBackPage180: rotateBack180,
        };
      }
    } catch (e) {
      // Fallback
    }
    return { ...DEFAULT_PLACARD_STYLING };
  }
}
