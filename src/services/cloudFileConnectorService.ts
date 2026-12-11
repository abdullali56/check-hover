/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { WorkbookModel } from '../types/spreadsheet';

export type CloudConnectorProvider =
  | 'microsoft_onedrive'
  | 'microsoft_sharepoint'
  | 'microsoft_graph'
  | 'google_drive'
  | 'google_sheets';

export interface CloudConnectorDescriptor {
  provider: CloudConnectorProvider;
  label: string;
  status: 'not_configured';
  requiredRequirements: string[];
  manualHandoffWorkflow: string;
}

export interface CloudFileConnector {
  readonly descriptor: CloudConnectorDescriptor;
  openRemoteFile(fileId: string): Promise<{ ok: false; error: string }>;
  saveRemoteFile(
    workbook: WorkbookModel,
    destinationId: string
  ): Promise<{ ok: false; error: string }>;
}

const CLOUD_CONNECTOR_DESCRIPTORS: CloudConnectorDescriptor[] = [
  {
    provider: 'microsoft_onedrive',
    label: 'Microsoft OneDrive',
    status: 'not_configured',
    requiredRequirements: [
      'Microsoft Entra ID app registration & tenant admin approval',
      'OAuth 2.0 delegated Files.ReadWrite scope',
      'Organization security & DLP policy approval',
    ],
    manualHandoffWorkflow:
      'Export .xlsx or .csv from DXB OPS Spreadsheet, then upload manually to OneDrive / Excel Online.',
  },
  {
    provider: 'microsoft_sharepoint',
    label: 'Microsoft SharePoint',
    status: 'not_configured',
    requiredRequirements: [
      'SharePoint site-scoped OAuth consent (Sites.ReadWrite.All or Sites.Selected)',
      'Tenant admin & AOCC security governance sign-off',
    ],
    manualHandoffWorkflow:
      'Export .xlsx or .csv from DXB OPS Spreadsheet and upload manually to the authorized SharePoint library.',
  },
  {
    provider: 'microsoft_graph',
    label: 'Microsoft Graph Workbook API',
    status: 'not_configured',
    requiredRequirements: [
      'Graph REST API credentials & server-side token broker',
      'Tenant permissions for /me/drive/items/{id}/workbook',
    ],
    manualHandoffWorkflow:
      'Use local .xlsx import/export until Graph OAuth and tenant configuration are provisioned.',
  },
  {
    provider: 'google_drive',
    label: 'Google Drive',
    status: 'not_configured',
    requiredRequirements: [
      'Google Cloud OAuth client & approved drive.file scope',
      'User OAuth consent flow',
    ],
    manualHandoffWorkflow:
      'Export .xlsx or .csv from DXB OPS Spreadsheet and upload manually to Google Drive.',
  },
  {
    provider: 'google_sheets',
    label: 'Google Sheets Conversion',
    status: 'not_configured',
    requiredRequirements: [
      'Authorized Google Drive / Sheets API OAuth scopes',
      'Explicit user-initiated export confirmation (never automatic operational upload)',
    ],
    manualHandoffWorkflow:
      'Export .xlsx or .csv, upload to Google Sheets, or download .xlsx/.csv from Google Sheets and import here.',
  },
];

class UnconfiguredCloudConnector implements CloudFileConnector {
  public readonly descriptor: CloudConnectorDescriptor;

  constructor(descriptor: CloudConnectorDescriptor) {
    this.descriptor = descriptor;
  }

  public async openRemoteFile(): Promise<{ ok: false; error: string }> {
    return {
      ok: false,
      error: `${this.descriptor.label} connector is not configured. ${this.descriptor.manualHandoffWorkflow}`,
    };
  }

  public async saveRemoteFile(): Promise<{ ok: false; error: string }> {
    return {
      ok: false,
      error: `${this.descriptor.label} connector is not configured. ${this.descriptor.manualHandoffWorkflow}`,
    };
  }
}

export const CloudFileConnectorRegistry = {
  listConnectors(): CloudConnectorDescriptor[] {
    return CLOUD_CONNECTOR_DESCRIPTORS.map((d) => ({ ...d }));
  },
  getConnector(provider: CloudConnectorProvider): CloudFileConnector {
    const found =
      CLOUD_CONNECTOR_DESCRIPTORS.find((d) => d.provider === provider) ||
      CLOUD_CONNECTOR_DESCRIPTORS[0];
    return new UnconfiguredCloudConnector(found);
  },
};
