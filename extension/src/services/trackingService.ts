import type { CreateTrackingPayload, CreateTrackingResponse } from '../types/mailpulse.ts';
import { getStoredAuth } from './authService.ts';

export async function getApiBaseUrl(): Promise<string> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const res = await chrome.storage.local.get(['mailpulse_api_url']);
    if (typeof res.mailpulse_api_url === 'string' && res.mailpulse_api_url.trim()) {
      return res.mailpulse_api_url.replace(/\/+$/, '');
    }
  }
  return 'http://localhost:3000';
}

export async function registerTrackedEmail(
  payload: CreateTrackingPayload,
): Promise<CreateTrackingResponse> {
  if (!payload.trackingEnabled) {
    throw new Error('Tracking is disabled for this message.');
  }

  const auth = await getStoredAuth();
  if (!auth) {
    throw new Error('Sign in to MailPulse to track emails.');
  }

  const apiBaseUrl = await getApiBaseUrl();
  const response = await fetch(`${apiBaseUrl}/api/emails`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errBody = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Tracking API error (${response.status})`);
  }

  return (await response.json()) as CreateTrackingResponse;
}

export function extractEligibleLinks(editorEl: HTMLElement): string[] {
  const anchors = Array.from(editorEl.querySelectorAll('a[href]'));
  const urls: string[] = [];
  for (const anchor of anchors) {
    const href = anchor.getAttribute('href') || '';
    try {
      const parsed = new URL(href);
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !href.includes('/api/click/')) {
        urls.push(parsed.toString());
      }
    } catch {
      // Skip invalid or relative hrefs
    }
  }
  return Array.from(new Set(urls)).slice(0, 50);
}
