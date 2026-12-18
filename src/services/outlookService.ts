export interface OutlookProfile {
  id: string;
  displayName: string;
  email: string;
  userPrincipalName: string;
  jobTitle: string;
  department: string;
  officeLocation: string;
  mobilePhone: string;
  businessPhones: string[];
  preferredLanguage: string;
  employeeId: string;
}

export interface OutlookStatus {
  configured: boolean;
  connected: boolean;
  account: OutlookProfile | null;
  missingEnv: string[];
  error?: string;
}

async function readJson<T>(res: Response): Promise<T> {
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = data?.error || `Outlook request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export const OutlookService = {
  loginUrl(returnTo?: string): string {
    const target = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
    return `/api/outlook/login?returnTo=${encodeURIComponent(target)}`;
  },

  photoUrl(userId: string): string {
    return `/api/outlook/users/${encodeURIComponent(userId)}/photo`;
  },

  outlookWebUrl(email?: string): string {
    if (!email) return 'https://outlook.office.com/mail/';
    return `https://outlook.office.com/mail/?login_hint=${encodeURIComponent(email)}`;
  },

  async getStatus(): Promise<OutlookStatus> {
    const res = await fetch('/api/outlook/status', { credentials: 'same-origin' });
    return readJson<OutlookStatus>(res);
  },

  async getMe(): Promise<OutlookProfile> {
    const res = await fetch('/api/outlook/me', { credentials: 'same-origin' });
    const data = await readJson<{ profile: OutlookProfile }>(res);
    return data.profile;
  },

  async searchUsers(search: string, limit = 10): Promise<OutlookProfile[]> {
    const params = new URLSearchParams({ search, limit: String(limit) });
    const res = await fetch(`/api/outlook/users?${params.toString()}`, { credentials: 'same-origin' });
    const data = await readJson<{ users: OutlookProfile[] }>(res);
    return Array.isArray(data.users) ? data.users : [];
  },

  async disconnect(): Promise<void> {
    const res = await fetch('/api/outlook/disconnect', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    await readJson<{ success: boolean }>(res);
  },
};
