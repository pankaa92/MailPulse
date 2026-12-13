import type { ExtensionUser } from '../types/mailpulse.ts';

const AUTH_STORAGE_KEY = 'mailpulse_auth';

export async function getStoredAuth(): Promise<ExtensionUser | null> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
  const data = await chrome.storage.local.get([AUTH_STORAGE_KEY]);
  const user = data[AUTH_STORAGE_KEY] as ExtensionUser | undefined;
  if (!user || !user.idToken || !user.uid) return null;
  return user;
}

export async function saveStoredAuth(user: ExtensionUser): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: user });
}

export async function clearStoredAuth(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.remove([AUTH_STORAGE_KEY]);
}

export async function refreshStoredAuth(current: ExtensionUser): Promise<ExtensionUser | null> {
  if (!current.refreshToken || !current.apiKey) return null;
  try {
    const res = await fetch(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(current.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(current.refreshToken)}`,
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { id_token?: string; refresh_token?: string };
    if (!data.id_token) return null;
    const updated: ExtensionUser = {
      ...current,
      idToken: data.id_token,
      refreshToken: data.refresh_token || current.refreshToken,
    };
    await saveStoredAuth(updated);
    return updated;
  } catch {
    return null;
  }
}

export async function verifyExtensionSession(
  apiBaseUrl: string,
  idToken: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/auth/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      return { ok: false, error: `API returned ${res.status}. Copy a fresh connection code.` };
    }
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        error: 'This URL does not host the MailPulse API. Open your Cloudflare Worker (*.workers.dev) dashboard URL and copy the Connection Code from there.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: `Could not reach ${apiBaseUrl}. Check that the Worker URL is correct and reachable.`,
    };
  }
}
