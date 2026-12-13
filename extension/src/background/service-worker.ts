import { getStoredAuth } from '../services/authService.ts';
import { dispatchDesktopNotification } from '../services/notificationService.ts';
import { getApiBaseUrl } from '../services/trackingService.ts';

const ALARM_NAME = 'mailpulse_poll_notifications';

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  await syncNotificationsAndStats();
});

async function syncNotificationsAndStats(): Promise<void> {
  const auth = await getStoredAuth();
  if (!auth) return;
  const apiBaseUrl = await getApiBaseUrl();

  try {
    const [notifRes, overviewRes] = await Promise.all([
      fetch(`${apiBaseUrl}/api/notifications`, {
        headers: { Authorization: `Bearer ${auth.idToken}` },
      }),
      fetch(`${apiBaseUrl}/api/analytics/overview`, {
        headers: { Authorization: `Bearer ${auth.idToken}` },
      }),
    ]);

    if (notifRes.ok) {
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

    if (overviewRes.ok) {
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
