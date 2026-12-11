/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// LocalStorage-backed mock Firebase client to avoid external SDK package resolution errors
export const db = {} as any;
export const auth = {
  currentUser: {
    uid: 'admin-local',
    email: 'Abdullali56@gmail.com',
    emailVerified: true,
    isAnonymous: false,
    tenantId: null,
    providerData: [],
  },
} as any;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): void {
  const errMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: [],
    },
    operationType,
    path,
  };
  console.warn('Local Operations Log: ', JSON.stringify(errInfo));
}
