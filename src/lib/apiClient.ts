import { auth } from './firebase.ts';

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function apiUrl(path: string): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!configured) return path;
  return `${configured}${path.startsWith('/') ? path : `/${path}`}`;
}

async function authHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders();
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: {
      ...headers,
      ...(init.headers || {}),
    },
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    const body = contentType.includes('application/json')
      ? ((await res.json().catch(() => ({}))) as { error?: string; detail?: string })
      : {};
    throw new Error(body.error || body.detail || `Request failed (${res.status})`);
  }

  if (!contentType.includes('application/json')) {
    throw new Error(
      'Backend API is not connected on this domain. Open your Cloudflare Worker URL directly, or set VITE_API_BASE_URL in Cloudflare Pages to your Worker URL.',
    );
  }

  return (await res.json()) as T;
}
