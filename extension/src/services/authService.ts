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

export async function verifyExtensionSession(apiBaseUrl: string, idToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/auth/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}
