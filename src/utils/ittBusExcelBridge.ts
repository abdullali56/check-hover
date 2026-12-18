/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Bridge from the ITT Bus window to the floating Excel tool.
 *
 * ITT Bus publishes its sheet when the operator clears the window. The Excel
 * tool reads the pending sheet on mount, so it also works when it opens after
 * the send, and it listens for later sends while it is open.
 */

export const ITT_BUS_EXCEL_SHEET_NAME = 'ITT BUS';

export interface IttBusExcelSheet {
  columns: string[];
  rows: string[][];
  sentAt: number;
}

type IttBusExcelListener = (sheet: IttBusExcelSheet) => void;

let pendingSheet: IttBusExcelSheet | null = null;
const listeners = new Set<IttBusExcelListener>();

/** Sends the sheet now and keeps it for an Excel tool that opens later. */
export function publishIttBusSheet(sheet: IttBusExcelSheet): void {
  pendingSheet = sheet;
  listeners.forEach((listener) => listener(sheet));
}

/** Reads the pending sheet once. A later open gets nothing twice. */
export function consumePendingIttBusSheet(): IttBusExcelSheet | null {
  const sheet = pendingSheet;
  pendingSheet = null;
  return sheet;
}

/** Listens for new sheets while the Excel tool is open. */
export function subscribeIttBusSheet(listener: IttBusExcelListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
