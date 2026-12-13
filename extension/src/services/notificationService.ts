import type { NotificationPrefs } from '../types/mailpulse.ts';

const DELIVERED_KEY = 'mailpulse_notified_ids';

function isWithinQuietHours(prefs: NotificationPrefs): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const now = new Date();
  const current = now.getHours() * 60 + now.getMinutes();
  const [sH, sM] = prefs.quietHoursStart.split(':').map(Number);
  const [eH, eM] = prefs.quietHoursEnd.split(':').map(Number);
  const start = sH * 60 + sM;
  const end = eH * 60 + eM;
  if (start <= end) return current >= start && current < end;
  return current >= start || current < end;
}

export async function dispatchDesktopNotification(params: {
  id: string;
  eventType: 'open_signal' | 'link_click' | 'tracking_issue';
  title: string;
  message: string;
}): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.notifications || !chrome.storage?.local) return;

  const data = await chrome.storage.local.get(['mailpulse_notifications', DELIVERED_KEY]);
  const prefs = (data.mailpulse_notifications as NotificationPrefs | undefined) || {
    openNotifications: true,
    clickNotifications: true,
    issueNotifications: true,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    soundEnabled: true,
  };

  if (params.eventType === 'open_signal' && !prefs.openNotifications) return;
  if (params.eventType === 'link_click' && !prefs.clickNotifications) return;
  if (params.eventType === 'tracking_issue' && !prefs.issueNotifications) return;
  if (isWithinQuietHours(prefs)) return;

  const notified = (data[DELIVERED_KEY] as string[] | undefined) || [];
  if (notified.includes(params.id)) return;

  chrome.notifications.create(`mailpulse_${params.id}`, {
    type: 'basic',
    iconUrl: 'icons/icon-128.png',
    title: params.title,
    message: params.message,
    silent: !prefs.soundEnabled,
    priority: 1,
  });

  const nextNotified = [params.id, ...notified].slice(0, 200);
  await chrome.storage.local.set({ [DELIVERED_KEY]: nextNotified });
}
