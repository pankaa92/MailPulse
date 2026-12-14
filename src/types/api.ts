export type EmailProvider = 'gmail' | 'outlook' | 'yahoo';

export type TrackingStatus =
  | 'Sent'
  | 'Delivery Confirmed'
  | 'Open Signal Detected'
  | 'Link Clicked'
  | 'No Open Signal'
  | 'Tracking Unavailable'
  | 'Bounced';

export interface RecipientRecord {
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

export interface TrackedEmailSummary {
  id: string;
  provider: EmailProvider;
  subject: string;
  sent_at: string;
  tracking_enabled: number;
  status: TrackingStatus;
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
  recipients?: RecipientRecord[];
}

export interface TrackingLinkRecord {
  id: string;
  email_id: string;
  recipient_id: string;
  recipient_email: string;
  original_url: string;
  click_count: number;
  created_at: string;
  revoked_at: string | null;
}

export interface TrackingEventRecord {
  id: string;
  email_id: string;
  recipient_id: string;
  recipient_email: string;
  link_id: string | null;
  original_url: string | null;
  event_type: 'pixel_request' | 'link_click' | 'read_receipt' | 'tracking_issue' | 'bounce';
  event_timestamp: string;
  event_classification:
    | 'estimated_human_signal'
    | 'possible_proxy_or_prefetch'
    | 'security_scanner_suspected'
    | 'explicit_read_receipt'
    | 'delivery_failure'
    | 'client_warning';
  user_agent_family: string;
  proxy_provider: string | null;
  subject?: string;
  provider?: EmailProvider;
}

export interface AnalyticsOverview {
  totalTrackedEmails: number;
  emailsWithOpenSignals: number;
  emailsWithClickActivity: number;
  noOpenSignalDetected: number;
  openSignalRate: number;
  clickEventRate: number;
  today: {
    tracked_today: number;
    opens_today: number;
    clicks_today: number;
  };
}

export interface DailyActivityPoint {
  date: string;
  trackedEmails: number;
  openSignals: number;
  linkClicks: number;
  automatedSignals: number;
}

export interface ProviderMetric {
  provider: EmailProvider;
  label: string;
  totalEmails: number;
  openSignals: number;
  linkClicks: number;
}

export interface UserProfileData {
  id: string;
  email: string;
  display_name: string;
  plan: 'starter' | 'pro' | 'team';
  privacy_consent_accepted: number;
}

export interface UserPreferencesData {
  user_id: string;
  global_tracking_enabled: number;
  default_compose_tracking: number;
  gmail_enabled: number;
  outlook_enabled: number;
  yahoo_enabled: number;
  track_links_by_default: number;
  retention_days: number;
  updated_at: string;
}

export interface NotificationSettingsData {
  user_id: string;
  open_notifications: number;
  click_notifications: number;
  issue_notifications: number;
  quiet_hours_enabled: number;
  quiet_hours_start: string;
  quiet_hours_end: string;
  sound_enabled: number;
  updated_at: string;
}

export interface ConnectedAccountData {
  id: string;
  user_id: string;
  provider: EmailProvider;
  email_address: string;
  display_name: string;
  enabled: number;
  last_synced_at: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  email_id: string | null;
  event_type: 'open_signal' | 'link_click' | 'tracking_issue';
  title: string;
  message: string;
  read_at: string | null;
  created_at: string;
}
