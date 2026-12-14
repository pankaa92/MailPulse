import { X } from 'lucide-react';
import {
  deriveEmailStatus,
  deriveRecipientStatus,
  type CanonicalEmailStatus,
} from '../../shared/emailStatus.ts';
import { EmailStatusIndicator } from './EmailStatusIndicator.tsx';
import type {
  AnalyticsOverview,
  TrackedEmailSummary,
  TrackingEventRecord,
  UserPreferencesData,
} from '../types/api.ts';

function mapEventStatus(eventType: string): CanonicalEmailStatus {
  if (eventType === 'link_click') return 'link_clicked';
  if (eventType === 'read_receipt') return 'delivery_confirmed';
  if (eventType === 'bounce') return 'bounced';
  if (eventType === 'tracking_issue') return 'tracking_unavailable';
  return 'open_signal_detected';
}

export function ExtensionPopupModal({
  open,
  userEmail,
  overview,
  preferences,
  emails,
  recentEvents,
  onTogglePreference,
  onSelectEmail,
  onNavigate,
  onClose,
}: {
  open: boolean;
  userEmail: string;
  overview: AnalyticsOverview | null;
  preferences: UserPreferencesData | null;
  emails: TrackedEmailSummary[];
  recentEvents: TrackingEventRecord[];
  onTogglePreference: (key: string, value: boolean) => Promise<void>;
  onSelectEmail?: (emailId: string) => void;
  onNavigate: (tab: 'overview' | 'settings') => void;
  onClose: () => void;
}) {
  if (!open) return null;

  const toggles = [
    { key: 'global_tracking_enabled', label: 'Global Tracking', value: Boolean(preferences?.global_tracking_enabled ?? true) },
    { key: 'gmail_enabled', label: 'Gmail', value: Boolean(preferences?.gmail_enabled ?? true) },
    { key: 'outlook_enabled', label: 'Outlook Web', value: Boolean(preferences?.outlook_enabled ?? true) },
    { key: 'yahoo_enabled', label: 'Yahoo Mail', value: Boolean(preferences?.yahoo_enabled ?? true) },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-end p-4 sm:p-6" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[370px] rounded-2xl bg-[#070B14] border border-slate-700/80 shadow-2xl p-4 space-y-3.5 mt-10"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-violet-600 flex items-center justify-center text-white font-bold text-xs shrink-0">
              M
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">MailPulse Extension</div>
              <div className="text-[11px] text-slate-400 truncate">{userEmail}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md hover:bg-slate-800 text-slate-400"
            aria-label="Close extension popup preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
            <div className="text-[11px] text-slate-400">Today Sent</div>
            <div className="text-lg font-semibold tabular-nums text-white">
              {overview?.today.tracked_today ?? 0}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
            <div className="text-[11px] text-slate-400">Opens</div>
            <div className="text-lg font-semibold tabular-nums text-emerald-400">
              {overview?.today.opens_today ?? 0}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
            <div className="text-[11px] text-slate-400">Clicks</div>
            <div className="text-lg font-semibold tabular-nums text-purple-400">
              {overview?.today.clicks_today ?? 0}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-lg bg-[#0D1322] border border-slate-800 divide-y divide-slate-800/80">
          {toggles.map((item) => (
            <div key={item.key} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
              <span className="text-xs font-medium text-slate-200">{item.label}</span>
              <button
                type="button"
                onClick={() => void onTogglePreference(item.key, !item.value)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                  item.value
                    ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {item.value ? 'Enabled' : 'Paused'}
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Tracked Emails</span>
            <span className="text-[10px] text-slate-500">Hover ticks for details</span>
          </div>
          {emails.length === 0 ? (
            <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800 text-xs text-slate-500">
              No tracked emails yet.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
              {emails.slice(0, 5).map((email) => {
                const status = deriveEmailStatus(email);
                const recipients = email.recipients || [];
                return (
                  <div
                    key={email.id}
                    onClick={() => {
                      if (onSelectEmail) {
                        onSelectEmail(email.id);
                        onClose();
                      }
                    }}
                    className="p-2 rounded-lg bg-[#0D1322] border border-slate-800 hover:border-slate-700 text-xs space-y-1 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-slate-200 truncate">{email.subject}</div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <EmailStatusIndicator
                          status={status}
                          size="sm"
                          automatedCount={email.automated_requests}
                          estimatedHumanCount={email.estimated_human_opens}
                          clickCount={email.click_events}
                          lastEventAt={email.last_open_at || email.sent_at}
                          deliverySource={email.delivery_source}
                          recipients={recipients}
                          emailMeta={{
                            tracking_enabled: email.tracking_enabled,
                            revoked_at: email.revoked_at,
                            status: email.status,
                          }}
                          tooltipSide="bottom"
                        />
                      </div>
                    </div>
                    {recipients.length > 1 ? (
                      <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        {recipients.slice(0, 3).map((rec) => (
                          <span key={rec.id} className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                            <EmailStatusIndicator
                              status={deriveRecipientStatus(rec, {
                                tracking_enabled: email.tracking_enabled,
                                revoked_at: email.revoked_at,
                                status: email.status,
                              })}
                              size="sm"
                              recipientEmail={rec.recipient_email}
                              automatedCount={rec.automated_requests}
                              estimatedHumanCount={rec.estimated_human_opens}
                              clickCount={rec.click_count}
                              lastEventAt={rec.last_open_at || rec.read_receipt_confirmed_at || rec.bounced_at}
                              deliverySource={rec.delivery_source}
                            />
                            <span className="truncate max-w-[90px]">{rec.recipient_email.split('@')[0]}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 truncate">
                        {email.recipients_csv || 'Recipient'} · <span className="capitalize">{email.provider}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-400">Recent Activity</div>
          {recentEvents.length === 0 ? (
            <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800 text-xs text-slate-500">
              No engagement signals detected yet today.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-28 overflow-y-auto pr-0.5">
              {recentEvents.slice(0, 3).map((evt) => (
                <div key={evt.id} className="p-2 rounded-lg bg-[#0D1322] border border-slate-800 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200 truncate">{evt.subject || 'Email'}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {evt.event_type === 'link_click'
                        ? 'Link click'
                        : evt.event_type === 'bounce'
                          ? 'Bounced'
                          : evt.event_type === 'read_receipt'
                            ? 'Confirmed receipt'
                            : 'Open signal'}{' '}
                      · {evt.recipient_email}
                    </div>
                  </div>
                  <EmailStatusIndicator
                    status={mapEventStatus(evt.event_type)}
                    size="sm"
                    recipientEmail={evt.recipient_email}
                    lastEventAt={evt.event_timestamp}
                    deliverySource={evt.proxy_provider}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onNavigate('overview');
              onClose();
            }}
            className="flex-1 py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
          >
            Open Dashboard
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('settings');
              onClose();
            }}
            className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            Settings
          </button>
        </div>
      </div>
    </div>
  );
}
