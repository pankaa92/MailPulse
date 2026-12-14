import { create } from 'zustand';
import type {
  ExtensionTrackedEmailSummary,
  NotificationPrefs,
  ProviderToggles,
  RecentActivityItem,
  TodaySummary,
} from '../types/mailpulse.ts';

interface ExtensionStoreState {
  apiBaseUrl: string;
  userEmail: string | null;
  displayName: string | null;
  connected: boolean;
  syncing: boolean;
  toggles: ProviderToggles;
  notifications: NotificationPrefs;
  today: TodaySummary;
  recentEmails: ExtensionTrackedEmailSummary[];
  recentActivity: RecentActivityItem[];
  setApiBaseUrl: (url: string) => void;
  setToggle: <K extends keyof ProviderToggles>(key: K, value: ProviderToggles[K]) => void;
  setNotificationPref: <K extends keyof NotificationPrefs>(key: K, value: NotificationPrefs[K]) => void;
  hydrateFromStorage: () => Promise<void>;
  refreshNow: () => Promise<void>;
}

const DEFAULT_TOGGLES: ProviderToggles = {
  globalTrackingEnabled: true,
  gmailEnabled: true,
  outlookEnabled: true,
  yahooEnabled: true,
  defaultComposeTracking: false,
  trackLinksByDefault: true,
};

const DEFAULT_NOTIFICATIONS: NotificationPrefs = {
  openNotifications: true,
  clickNotifications: true,
  issueNotifications: true,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  soundEnabled: true,
};

export const useExtensionStore = create<ExtensionStoreState>((set, get) => ({
  apiBaseUrl: 'https://yourmailpulse.pages.dev',
  userEmail: null,
  displayName: null,
  connected: false,
  syncing: false,
  toggles: DEFAULT_TOGGLES,
  notifications: DEFAULT_NOTIFICATIONS,
  today: { trackedToday: 0, opensToday: 0, clicksToday: 0 },
  recentEmails: [],
  recentActivity: [],

  setApiBaseUrl: (url) => {
    set({ apiBaseUrl: url });
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ mailpulse_api_url: url });
    }
  },

  setToggle: (key, value) => {
    const next = { ...get().toggles, [key]: value };
    set({ toggles: next });
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ mailpulse_toggles: next });
    }
  },

  setNotificationPref: (key, value) => {
    const next = { ...get().notifications, [key]: value };
    set({ notifications: next });
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ mailpulse_notifications: next });
    }
  },

  hydrateFromStorage: async () => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const result = await chrome.storage.local.get([
      'mailpulse_api_url',
      'mailpulse_auth',
      'mailpulse_toggles',
      'mailpulse_notifications',
      'mailpulse_today',
      'mailpulse_recent',
      'mailpulse_recent_emails',
    ]);
    set({
      apiBaseUrl: (result.mailpulse_api_url as string) || get().apiBaseUrl,
      userEmail: (result.mailpulse_auth as { email?: string } | undefined)?.email || null,
      displayName: (result.mailpulse_auth as { displayName?: string } | undefined)?.displayName || null,
      connected: Boolean((result.mailpulse_auth as { idToken?: string } | undefined)?.idToken),
      toggles: (result.mailpulse_toggles as ProviderToggles) || DEFAULT_TOGGLES,
      notifications: (result.mailpulse_notifications as NotificationPrefs) || DEFAULT_NOTIFICATIONS,
      today: (result.mailpulse_today as TodaySummary) || { trackedToday: 0, opensToday: 0, clicksToday: 0 },
      recentEmails: (result.mailpulse_recent_emails as ExtensionTrackedEmailSummary[]) || [],
      recentActivity: (result.mailpulse_recent as RecentActivityItem[]) || [],
    });
  },

  refreshNow: async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    set({ syncing: true });
    try {
      await new Promise<void>((resolve) => {
        chrome.runtime.sendMessage({ type: 'MAILPULSE_SYNC_NOW' }, () => {
          resolve();
        });
      });
      await get().hydrateFromStorage();
    } finally {
      set({ syncing: false });
    }
  },
}));
