import { getStoredAuth, refreshStoredAuth } from '../services/authService.ts';
import { dispatchDesktopNotification } from '../services/notificationService.ts';
import { getApiBaseUrl } from '../services/trackingService.ts';
import type {
  CreateTrackingPayload,
  ExtensionTrackedEmailSummary,
  ExtensionUser,
  RecentActivityItem,
} from '../types/mailpulse.ts';

const ALARM_NAME = 'mailpulse_poll_notifications';

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  void syncNotificationsAndStats();
});

chrome.runtime.onStartup?.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  void syncNotificationsAndStats();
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
    // Refresh cached tracked emails and today's stats immediately so popup and Sent folders stay up to date
    void syncNotificationsAndStats();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: `Cannot reach MailPulse API (${apiBaseUrl}). Open Extension Settings and paste a fresh Connection Code.`,
    };
  }
}

async function fetchTrackedEmailsFromWorker(): Promise<
  { ok: true; emails: ExtensionTrackedEmailSummary[] } | { ok: false; error: string }
> {
  const auth = await getStoredAuth();
  if (!auth) {
    return { ok: false, error: 'Not signed in' };
  }

  const apiBaseUrl = await getApiBaseUrl();
  try {
    const { response } = await fetchWithAutoRefresh(apiBaseUrl, '/api/emails?days=90', {}, auth);
    if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json')) {
      return { ok: false, error: `Failed to fetch tracked emails (${response.status})` };
    }
    const data = (await response.json()) as { emails?: ExtensionTrackedEmailSummary[] };
    const emails = Array.isArray(data.emails) ? data.emails : [];
    await chrome.storage.local.set({ mailpulse_recent_emails: emails });
    return { ok: true, emails };
  } catch {
    return { ok: false, error: 'Unable to reach MailPulse API' };
  }
}

async function syncNotificationsAndStats(): Promise<void> {
  let auth = await getStoredAuth();
  if (!auth) return;
  const apiBaseUrl = await getApiBaseUrl();

  try {
    const notifResult = await fetchWithAutoRefresh(apiBaseUrl, '/api/notifications', {}, auth);
    auth = notifResult.auth;

    const [overviewResult, activityResult, emailsResult] = await Promise.all([
      fetchWithAutoRefresh(apiBaseUrl, '/api/analytics/overview', {}, auth),
      fetchWithAutoRefresh(apiBaseUrl, '/api/analytics/activity?days=14', {}, auth),
      fetchWithAutoRefresh(apiBaseUrl, '/api/emails?days=90', {}, auth),
    ]);

    const notifRes = notifResult.response;
    const overviewRes = overviewResult.response;
    const activityRes = activityResult.response;
    const emailsRes = emailsResult.response;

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

    const storagePatch: Record<string, unknown> = {};

    if (overviewRes.ok && (overviewRes.headers.get('content-type') || '').includes('application/json')) {
      const overview = (await overviewRes.json()) as {
        today?: { tracked_today: number; opens_today: number; clicks_today: number };
      };
      if (overview.today) {
        storagePatch.mailpulse_today = {
          trackedToday: overview.today.tracked_today,
          opensToday: overview.today.opens_today,
          clicksToday: overview.today.clicks_today,
        };
      }
    }

    if (activityRes.ok && (activityRes.headers.get('content-type') || '').includes('application/json')) {
      const activity = (await activityRes.json()) as {
        recentEvents?: Array<{
          id: string;
          email_id: string;
          subject?: string;
          recipient_email: string;
          event_type: string;
          event_classification: string;
          event_timestamp: string;
        }>;
      };
      if (Array.isArray(activity.recentEvents)) {
        const mapped: RecentActivityItem[] = activity.recentEvents.slice(0, 20).map((ev) => ({
          id: ev.id,
          emailId: ev.email_id,
          subject: ev.subject || 'Tracked Email',
          recipientEmail: ev.recipient_email,
          eventType: ev.event_type,
          classification: ev.event_classification,
          timestamp: ev.event_timestamp,
        }));
        storagePatch.mailpulse_recent = mapped;
      }
    }

    if (emailsRes.ok && (emailsRes.headers.get('content-type') || '').includes('application/json')) {
      const emailsData = (await emailsRes.json()) as { emails?: ExtensionTrackedEmailSummary[] };
      if (Array.isArray(emailsData.emails)) {
        storagePatch.mailpulse_recent_emails = emailsData.emails;
      }
    }

    if (Object.keys(storagePatch).length > 0) {
      await chrome.storage.local.set(storagePatch);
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

  if (message?.type === 'MAILPULSE_FETCH_TRACKED_EMAILS') {
    void fetchTrackedEmailsFromWorker().then(sendResponse);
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
