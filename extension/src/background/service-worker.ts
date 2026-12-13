import { getStoredAuth, refreshStoredAuth } from '../services/authService.ts';
import { dispatchDesktopNotification } from '../services/notificationService.ts';
import { getApiBaseUrl } from '../services/trackingService.ts';
import type { CreateTrackingPayload, ExtensionUser } from '../types/mailpulse.ts';

const ALARM_NAME = 'mailpulse_poll_notifications';

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  await syncNotificationsAndStats();
});

async function fetchWithAutoRefresh(
  apiBaseUrl: string,
  path: string,
  init: RequestInit,
  auth: ExtensionUser,
): Promise<{ response: Response; auth: ExtensionUser }> {
  const makeRequest = (token: string) =>
    fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

  let response = await makeRequest(auth.idToken);
  if (response.status === 401) {
    const refreshed = await refreshStoredAuth(auth);
    if (refreshed) {
      response = await makeRequest(refreshed.idToken);
      return { response, auth: refreshed };
    }
  }
  return { response, auth };
}

async function createTrackedEmailFromWorker(
  payload: CreateTrackingPayload,
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  if (!payload?.trackingEnabled) {
    return { ok: false, error: 'Tracking is disabled for this message.' };
  }

  const auth = await getStoredAuth();
  if (!auth) {
    return { ok: false, error: 'Sign in to MailPulse to track emails.' };
  }

  const apiBaseUrl = await getApiBaseUrl();

  try {
    const { response } = await fetchWithAutoRefresh(
      apiBaseUrl,
      '/api/emails',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      auth,
    );

    const contentType = response.headers.get('content-type') || '';
    if (!response.ok) {
      if (response.status === 401) {
        return { ok: false, error: 'Session expired. Copy a fresh Connection Code from MailPulse Settings.' };
      }
      const errBody = contentType.includes('application/json')
        ? ((await response.json().catch(() => ({}))) as { error?: string })
        : {};
      return { ok: false, error: errBody.error || `Tracking API error (${response.status})` };
    }

    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        error: `Configured URL (${apiBaseUrl}) does not host the API. Connect to your Worker URL in Extension Settings.`,
      };
    }

    const data = await response.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: `Cannot reach MailPulse API (${apiBaseUrl}). Open Extension Settings and paste a fresh Connection Code.`,
    };
  }
}

async function syncNotificationsAndStats(): Promise<void> {
  let auth = await getStoredAuth();
  if (!auth) return;
  const apiBaseUrl = await getApiBaseUrl();

  try {
    const notifResult = await fetchWithAutoRefresh(apiBaseUrl, '/api/notifications', {}, auth);
    auth = notifResult.auth;
    const overviewResult = await fetchWithAutoRefresh(apiBaseUrl, '/api/analytics/overview', {}, auth);

    const notifRes = notifResult.response;
    const overviewRes = overviewResult.response;

    if (notifRes.ok && (notifRes.headers.get('content-type') || '').includes('application/json')) {
      const data = (await notifRes.json()) as {
        notifications: Array<{
          id: string;
          event_type: 'open_signal' | 'link_click' | 'tracking_issue';
          title: string;
          message: string;
          read_at: string | null;
        }>;
      };
      for (const item of data.notifications) {
        if (!item.read_at) {
          await dispatchDesktopNotification({
            id: item.id,
            eventType: item.event_type,
            title: item.title,
            message: item.message,
          });
        }
      }
    }

    if (overviewRes.ok && (overviewRes.headers.get('content-type') || '').includes('application/json')) {
      const overview = (await overviewRes.json()) as {
        today?: { tracked_today: number; opens_today: number; clicks_today: number };
      };
      if (overview.today) {
        await chrome.storage.local.set({
          mailpulse_today: {
            trackedToday: overview.today.tracked_today,
            opensToday: overview.today.opens_today,
            clicksToday: overview.today.clicks_today,
          },
        });
      }
    }
  } catch {
    // Silent retry on next alarm cycle
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'MAILPULSE_CREATE_TRACKED_EMAIL') {
    void createTrackedEmailFromWorker(message.payload as CreateTrackingPayload).then(sendResponse);
    return true;
  }

  if (message?.type === 'MAILPULSE_SYNC_NOW') {
    void syncNotificationsAndStats().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === 'MAILPULSE_REQUEST_HOST_PERMISSION' && typeof message.origin === 'string') {
    chrome.permissions.request({ origins: [message.origin] }, (granted) => {
      sendResponse({ granted });
    });
    return true;
  }

  return false;
});
