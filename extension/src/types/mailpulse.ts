export type EmailProvider = 'gmail' | 'outlook' | 'yahoo';

export interface ExtensionUser {
  uid: string;
  email: string;
  displayName: string;
  idToken: string;
  refreshToken?: string;
  apiKey?: string;
}

export interface ProviderToggles {
  globalTrackingEnabled: boolean;
  gmailEnabled: boolean;
  outlookEnabled: boolean;
  yahooEnabled: boolean;
  defaultComposeTracking: boolean;
  trackLinksByDefault: boolean;
}

export interface NotificationPrefs {
  openNotifications: boolean;
  clickNotifications: boolean;
  issueNotifications: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  soundEnabled: boolean;
}

export interface TodaySummary {
  trackedToday: number;
  opensToday: number;
  clicksToday: number;
}

export interface RecentActivityItem {
  id: string;
  emailId: string;
  subject: string;
  recipientEmail: string;
  eventType: string;
  classification: string;
  timestamp: string;
}

export interface ExtensionRecipientStatus {
  id: string;
  email_id: string;
  recipient_email: string;
  first_open_at: string | null;
  last_open_at: string | null;
  raw_image_requests: number;
  automated_requests: number;
  estimated_human_opens: number;
  click_count: number;
  read_receipt_confirmed_at: string | null;
  delivery_source?: string | null;
  bounced_at?: string | null;
}

export interface ExtensionTrackedEmailSummary {
  id: string;
  provider: EmailProvider;
  subject: string;
  sent_at: string;
  tracking_enabled: number;
  status: string;
  revoked_at: string | null;
  created_at: string;
  recipients_csv: string | null;
  first_open_at: string | null;
  last_open_at: string | null;
  raw_image_requests: number;
  automated_requests: number;
  estimated_human_opens: number;
  click_events: number;
  delivery_confirmed_count?: number;
  bounce_count?: number;
  delivery_source?: string | null;
  recipients?: ExtensionRecipientStatus[];
}

export interface CreateTrackingPayload {
  provider: EmailProvider;
  subject: string;
  recipients: string[];
  links: string[];
  trackingEnabled: boolean;
}

export interface CreateTrackingResponse {
  email: {
    id: string;
    provider: EmailProvider;
    subject: string;
    sentAt: string;
    status: string;
    trackingEnabled: boolean;
  };
  recipients: Array<{
    recipientId: string;
    recipientEmail: string;
    pixelToken: string;
    pixelUrl: string;
    links: Array<{
      linkId: string;
      originalUrl: string;
      clickToken: string;
      clickUrl: string;
    }>;
  }>;
}
