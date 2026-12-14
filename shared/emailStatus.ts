export type CanonicalEmailStatus =
  | 'sent'
  | 'delivery_confirmed'
  | 'open_signal_detected'
  | 'link_clicked'
  | 'bounced'
  | 'tracking_unavailable';

export interface RecipientStatusInput {
  id?: string;
  recipient_email: string;
  first_open_at?: string | null;
  last_open_at?: string | null;
  raw_image_requests?: number;
  automated_requests?: number;
  estimated_human_opens?: number;
  click_count?: number;
  read_receipt_confirmed_at?: string | null;
  delivery_confirmed_at?: string | null;
  delivery_source?: string | null;
  bounced_at?: string | null;
}

export interface EmailStatusInput {
  status?: string | null;
  tracking_enabled?: number | boolean | null;
  revoked_at?: string | null;
  first_open_at?: string | null;
  last_open_at?: string | null;
  raw_image_requests?: number;
  automated_requests?: number;
  estimated_human_opens?: number;
  click_events?: number;
  delivery_confirmed_count?: number;
  bounce_count?: number;
  recipients?: RecipientStatusInput[];
}

export interface StatusMetadata {
  status: CanonicalEmailStatus;
  label: string;
  shortLabel: string;
  color: string;
  textColor?: string;
  accentBg: string;
  summary: string;
  disclaimer: string;
}

export const STATUS_METADATA: Record<CanonicalEmailStatus, StatusMetadata> = {
  sent: {
    status: 'sent',
    label: 'Sent',
    shortLabel: 'Sent',
    color: '#94A3B8',
    accentBg: 'rgba(148, 163, 184, 0.14)',
    summary: 'Email sent successfully from the sending platform.',
    disclaimer: 'Sending does not confirm recipient delivery or reading.',
  },
  delivery_confirmed: {
    status: 'delivery_confirmed',
    label: 'Delivery Confirmed',
    shortLabel: 'Delivered',
    color: '#94A3B8',
    accentBg: 'rgba(148, 163, 184, 0.16)',
    summary: 'Delivery confirmation received from a reliable delivery-status source.',
    disclaimer: 'Confirmed by explicit delivery status notification or returned receipt.',
  },
  open_signal_detected: {
    status: 'open_signal_detected',
    label: 'Open Signal Detected',
    shortLabel: 'Open Signal',
    color: '#2563EB',
    textColor: '#60A5FA',
    accentBg: 'rgba(37, 99, 235, 0.18)',
    summary: 'An email open tracking pixel request was detected.',
    disclaimer:
      'An image request indicates a tracking pixel fetch and does not prove a human read the email (may reflect mail proxies or prefetchers).',
  },
  link_clicked: {
    status: 'link_clicked',
    label: 'Link Clicked',
    shortLabel: 'Clicked',
    color: '#A855F7',
    accentBg: 'rgba(168, 85, 247, 0.18)',
    summary: 'Recipient interaction with a tracked link was detected.',
    disclaimer:
      'Link redirects can occasionally be triggered by corporate URL security scanners before delivery.',
  },
  bounced: {
    status: 'bounced',
    label: 'Bounced',
    shortLabel: 'Bounced',
    color: '#EF4444',
    accentBg: 'rgba(239, 68, 68, 0.16)',
    summary: 'Delivery failure or bounce event recorded.',
    disclaimer: 'The message could not be delivered to the recipient mailbox.',
  },
  tracking_unavailable: {
    status: 'tracking_unavailable',
    label: 'Tracking Unavailable',
    shortLabel: 'Unavailable',
    color: '#F59E0B',
    accentBg: 'rgba(245, 158, 11, 0.16)',
    summary: 'Tracking is disabled, revoked, or unavailable for this email.',
    disclaimer: 'No tracking pixels or link redirects are active for this message.',
  },
};

export function deriveRecipientStatus(
  recipient: RecipientStatusInput,
  emailMeta?: { tracking_enabled?: number | boolean | null; revoked_at?: string | null; status?: string | null },
): CanonicalEmailStatus {
  if (emailMeta?.revoked_at || emailMeta?.tracking_enabled === 0 || emailMeta?.tracking_enabled === false) {
    return 'tracking_unavailable';
  }
  if (emailMeta?.status === 'Tracking Unavailable') {
    return 'tracking_unavailable';
  }
  if (recipient.bounced_at) {
    return 'bounced';
  }
  if ((recipient.click_count ?? 0) > 0) {
    return 'link_clicked';
  }
  if (recipient.first_open_at || (recipient.raw_image_requests ?? 0) > 0) {
    return 'open_signal_detected';
  }
  if (recipient.delivery_confirmed_at || recipient.read_receipt_confirmed_at) {
    return 'delivery_confirmed';
  }
  if (recipient.bounced_at === undefined && emailMeta?.status === 'Bounced') {
    return 'bounced';
  }
  if (
    recipient.delivery_confirmed_at === undefined &&
    recipient.read_receipt_confirmed_at === undefined &&
    emailMeta?.status === 'Delivery Confirmed'
  ) {
    return 'delivery_confirmed';
  }
  return 'sent';
}

export function deriveEmailStatus(email: EmailStatusInput): CanonicalEmailStatus {
  if (email.revoked_at || email.tracking_enabled === 0 || email.tracking_enabled === false) {
    return 'tracking_unavailable';
  }
  if (email.status === 'Tracking Unavailable') {
    return 'tracking_unavailable';
  }

  if (email.recipients && email.recipients.length > 0) {
    const statuses = email.recipients.map((r) => deriveRecipientStatus(r, email));
    if (statuses.includes('link_clicked')) return 'link_clicked';
    if (statuses.includes('open_signal_detected')) return 'open_signal_detected';
    if (statuses.includes('delivery_confirmed')) return 'delivery_confirmed';
    if (statuses.every((s) => s === 'bounced')) return 'bounced';
    if (statuses.includes('bounced') && email.status === 'Bounced') return 'bounced';
    return 'sent';
  }

  if ((email.click_events ?? 0) > 0 || email.status === 'Link Clicked') {
    return 'link_clicked';
  }
  if (email.first_open_at || (email.raw_image_requests ?? 0) > 0 || email.status === 'Open Signal Detected') {
    return 'open_signal_detected';
  }
  if ((email.delivery_confirmed_count ?? 0) > 0 || email.status === 'Delivery Confirmed') {
    return 'delivery_confirmed';
  }
  if (email.status === 'Bounced' || (email.bounce_count ?? 0) > 0) {
    return 'bounced';
  }
  return 'sent';
}

export function formatTooltipText(params: {
  status: CanonicalEmailStatus;
  recipientEmail?: string | null;
  automatedCount?: number;
  estimatedHumanCount?: number;
  clickCount?: number;
  lastEventAt?: string | null;
  deliverySource?: string | null;
  recipients?: RecipientStatusInput[];
  emailMeta?: { tracking_enabled?: number | boolean | null; revoked_at?: string | null; status?: string | null };
}): { title: string; lines: string[]; fullText: string } {
  const meta = STATUS_METADATA[params.status];
  const lines: string[] = [meta.summary];

  if (params.status === 'open_signal_detected') {
    const auto = params.automatedCount ?? 0;
    const human = params.estimatedHumanCount ?? 0;
    if (auto > 0 || human > 0) {
      lines.push(`Signals: ${human} estimated human, ${auto} automated/proxy.`);
    }
  }

  if (params.status === 'link_clicked' && (params.clickCount ?? 0) > 0) {
    lines.push(`Recorded link clicks: ${params.clickCount}.`);
  }

  if (params.deliverySource) {
    lines.push(`Source: ${params.deliverySource}`);
  }

  if (params.recipientEmail) {
    lines.push(`Recipient: ${params.recipientEmail}`);
  }

  if (params.lastEventAt) {
    lines.push(`Latest event: ${new Date(params.lastEventAt).toLocaleString()}`);
  }

  if (params.recipients && params.recipients.length > 1) {
    lines.push('Recipients:');
    for (const r of params.recipients.slice(0, 5)) {
      const rStatus = deriveRecipientStatus(r, params.emailMeta);
      lines.push(`• ${r.recipient_email}: ${STATUS_METADATA[rStatus].label}`);
    }
    if (params.recipients.length > 5) {
      lines.push(`• +${params.recipients.length - 5} more recipients`);
    }
  }

  lines.push(meta.disclaimer);
  return {
    title: meta.label,
    lines,
    fullText: `${meta.label} — ${lines.join(' ')}`,
  };
}
