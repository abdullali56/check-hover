/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ToolDefinition } from '../../types/placard';

export const PAGING_PLACARD_TOOL_ID = 'paging_placard';
export const ACTION_PLAN_TOOL_ID = 'action_plan';
export const ITT_BUS_TOOL_ID = 'itt_bus';
export const DXB_OPS_DEVELOPER_TOOL_ID = 'dxb_ops_developer';
export const OPERATIONS_FOLLOW_UP_TOOL_ID = 'operations_follow_up';
export const ITT_BUS_TEAMS_CONVERTER_TOOL_ID = 'itt_bus_teams_converter';
export const DESIGN_MD_STUDIO_TOOL_ID = 'design_md_studio';
export const GOOGLE_EXCEL_TOOL_ID = 'google_excel';
export const NOTEBOOK_TEXT_TOOL_ID = 'notebook_text';

export const ITT_BUS_TEAMS_CONVERTER_DEFINITION: ToolDefinition = {
  id: ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
  title: 'ITT Bus to Teams Converter',
  iconName: 'Bus',
  defaultWidth: 1080,
  defaultHeight: 780,
  minWidth: 680,
  minHeight: 480,
  enabled: true,
  allowDuplicate: false,
  description: 'Convert MACS TI/ALL reports or Action Plan connections into separate, compact Microsoft Teams messages for A, B, C, and Echo gates.',
};

export const DESIGN_MD_STUDIO_DEFINITION: ToolDefinition = {
  id: DESIGN_MD_STUDIO_TOOL_ID,
  title: 'DESIGN.md Theme Studio',
  iconName: 'Palette',
  defaultWidth: 420,
  defaultHeight: 740,
  minWidth: 360,
  minHeight: 480,
  enabled: true,
  allowDuplicate: false,
  description: 'AOCC Theme Studio, live design token editor, and DESIGN.md markdown generator.',
};

export const PAGING_PLACARD_DEFINITION: ToolDefinition = {
  id: PAGING_PLACARD_TOOL_ID,
  title: 'Paging Placard',
  iconName: 'Badge',
  defaultWidth: 920,
  defaultHeight: 740,
  minWidth: 620,
  minHeight: 480,
  enabled: true,
  allowDuplicate: false,
  description: 'AOCC High-Visibility Paging Placard for passenger intercepts, connections, and gate paged transfers.',
};

export const ACTION_PLAN_DEFINITION: ToolDefinition = {
  id: ACTION_PLAN_TOOL_ID,
  title: 'Action Plan',
  iconName: 'FileSpreadsheet',
  defaultWidth: 1100,
  defaultHeight: 800,
  minWidth: 760,
  minHeight: 540,
  enabled: true,
  allowDuplicate: false,
  description: 'AOCC Action Plan passenger source of truth, connection lifecycle tracking, and flight manifest audits.',
};

export const ITT_BUS_DEFINITION: ToolDefinition = {
  id: ITT_BUS_TOOL_ID,
  title: 'ITT Bus',
  iconName: 'Bus',
  defaultWidth: 1080,
  defaultHeight: 780,
  minWidth: 740,
  minHeight: 520,
  enabled: false,
  allowDuplicate: false,
  description: 'Deprecated alias redirected to ITT Bus to Teams Converter.',
};

export const DXB_OPS_DEVELOPER_DEFINITION: ToolDefinition = {
  id: DXB_OPS_DEVELOPER_TOOL_ID,
  title: 'DXB OPS Developer Center',
  iconName: 'Cpu',
  defaultWidth: 1060,
  defaultHeight: 780,
  minWidth: 720,
  minHeight: 520,
  enabled: true,
  allowDuplicate: false,
  description: 'DXB OPS Developer QA Auditor, Self-Diagnosing System, Bug Logs, Locked Rules, and Automated Verification Engine.',
};

export const OPERATIONS_FOLLOW_UP_DEFINITION: ToolDefinition = {
  id: OPERATIONS_FOLLOW_UP_TOOL_ID,
  title: 'Operations Follow-Up Center',
  iconName: 'Layers',
  defaultWidth: 1100,
  defaultHeight: 800,
  minWidth: 760,
  minHeight: 540,
  enabled: true,
  allowDuplicate: false,
  description: 'Operational source management layer integrated with ECC Universal Engine v2.2.3 for validation, diagnostics, and passenger audits.',
};

export const GOOGLE_EXCEL_DEFINITION: ToolDefinition = {
  id: GOOGLE_EXCEL_TOOL_ID,
  title: 'Excel',
  iconName: 'FileSpreadsheet',
  defaultWidth: 1020,
  defaultHeight: 720,
  minWidth: 560,
  minHeight: 420,
  enabled: true,
  allowDuplicate: false,
  description: 'Interactive AOCC spreadsheet with formulas, multi-sheet tabs, CSV import/export, and live flight sync.',
};

export const NOTEBOOK_TEXT_DEFINITION: ToolDefinition = {
  id: NOTEBOOK_TEXT_TOOL_ID,
  title: 'Notebook.text',
  iconName: 'FileText',
  defaultWidth: 820,
  defaultHeight: 640,
  minWidth: 480,
  minHeight: 380,
  enabled: true,
  allowDuplicate: false,
  description: 'Multi-note plain text (.txt) workspace for shift handover logs, quick memos, and find/replace.',
};

type RegistryListener = () => void;

export class ToolRegistry {
  private static tools: Map<string, ToolDefinition> = new Map([
    [PAGING_PLACARD_TOOL_ID, PAGING_PLACARD_DEFINITION],
    [ACTION_PLAN_TOOL_ID, ACTION_PLAN_DEFINITION],
    [ITT_BUS_TEAMS_CONVERTER_TOOL_ID, ITT_BUS_TEAMS_CONVERTER_DEFINITION],
    [GOOGLE_EXCEL_TOOL_ID, GOOGLE_EXCEL_DEFINITION],
    [NOTEBOOK_TEXT_TOOL_ID, NOTEBOOK_TEXT_DEFINITION],
    [OPERATIONS_FOLLOW_UP_TOOL_ID, OPERATIONS_FOLLOW_UP_DEFINITION],
    [DXB_OPS_DEVELOPER_TOOL_ID, DXB_OPS_DEVELOPER_DEFINITION],
    [DESIGN_MD_STUDIO_TOOL_ID, DESIGN_MD_STUDIO_DEFINITION],
  ]);

  private static listeners = new Set<RegistryListener>();

  public static registerTool(def: ToolDefinition): void {
    this.tools.set(def.id, def);
    this.listeners.forEach((fn) => fn());
  }

  public static getTool(id: string): ToolDefinition | undefined {
    return this.tools.get(id);
  }

  public static getAllTools(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  public static subscribe(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
