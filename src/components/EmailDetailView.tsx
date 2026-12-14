import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ExternalLink,
  Info,
  MousePointerClick,
  Radio,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { deriveEmailStatus, deriveRecipientStatus } from '../../shared/emailStatus.ts';
import { EmailStatusIndicator } from './EmailStatusIndicator.tsx';
import { apiFetch } from '../lib/apiClient.ts';
import type {
  RecipientRecord,
  TrackingEventRecord,
  TrackingLinkRecord,
} from '../types/api.ts';

interface EmailDetailData {
  email: {
    id: string;
    provider: string;
    subject: string;
    sent_at: string;
    tracking_enabled: number;
    status: string;
    revoked_at: string | null;
  };
  recipients: RecipientRecord[];
  links: TrackingLinkRecord[];
  events: TrackingEventRecord[];
}

interface EmailDetailViewProps {
  emailId: string;
  onBack: () => void;
  onUpdated: () => void;
}

export function EmailDetailView({ emailId, onBack, onUpdated }: EmailDetailViewProps) {
  const [detail, setDetail] = useState<EmailDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<EmailDetailData>(`/api/emails/${emailId}`);
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load email activity.');
    } finally {
      setLoading(false);
    }
  }, [emailId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleConfirmDelivery = async (recipientId?: string) => {
    setActionBusy(true);
    try {
      await apiFetch(`/api/emails/${emailId}/delivery-confirm`, {
        method: 'POST',
        body: JSON.stringify(recipientId ? { recipientId } : {}),
      });
      await loadDetail();
      onUpdated();
    } finally {
      setActionBusy(false);
    }
  };

  const handleRecordReadReceipt = async (recipientId?: string) => {
    setActionBusy(true);
    try {
      await apiFetch(`/api/emails/${emailId}/read-receipt`, {
        method: 'POST',
        body: JSON.stringify(recipientId ? { recipientId } : {}),
      });
      await loadDetail();
      onUpdated();
    } finally {
      setActionBusy(false);
    }
  };

  const handleRecordBounce = async (recipientId?: string) => {
    setActionBusy(true);
    try {
      await apiFetch(`/api/emails/${emailId}/bounce`, {
        method: 'POST',
        body: JSON.stringify(recipientId ? { recipientId } : {}),
      });
      await loadDetail();
      onUpdated();
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevoke = async () => {
    setActionBusy(true);
    try {
      await apiFetch(`/api/emails/${emailId}/revoke`, { method: 'POST' });
      await loadDetail();
      onUpdated();
    } finally {
      setActionBusy(false);
    }
  };

  const handleDelete = async () => {
    setActionBusy(true);
    try {
      await apiFetch(`/api/emails/${emailId}`, { method: 'DELETE' });
      onUpdated();
      onBack();
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-sm text-slate-400">Loading email engagement timeline...</div>;
  }

  if (error || !detail) {
    return (
      <div className="p-6 rounded-xl bg-[#0D1322] border border-slate-800 space-y-4">
        <p className="text-sm text-red-300">{error || 'Email not found'}</p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 text-xs font-medium text-slate-200"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Tracked Emails</span>
        </button>
      </div>
    );
  }

  const primaryRecipient = detail.recipients[0];
  const totalImageRequests = detail.recipients.reduce((acc, r) => acc + r.raw_image_requests, 0);
  const totalAutomated = detail.recipients.reduce((acc, r) => acc + r.automated_requests, 0);
  const totalHuman = detail.recipients.reduce((acc, r) => acc + r.estimated_human_opens, 0);
  const totalClicks = detail.recipients.reduce((acc, r) => acc + r.click_count, 0);
  const overallStatus = deriveEmailStatus({
    ...detail.email,
    raw_image_requests: totalImageRequests,
    automated_requests: totalAutomated,
    estimated_human_opens: totalHuman,
    click_events: totalClicks,
    recipients: detail.recipients,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Tracked Emails</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void handleConfirmDelivery()}
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            Confirm Delivery (DSN)
          </button>
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void handleRecordReadReceipt()}
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            Log Returned Read Receipt
          </button>
          {!detail.email.revoked_at && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={handleRevoke}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-950/50 hover:bg-amber-950/80 border border-amber-700/40 text-xs font-medium text-amber-200 transition-colors"
            >
              <ShieldOff className="w-3.5 h-3.5" />
              <span>Revoke Tracking</span>
            </button>
          )}
          <button
            type="button"
            disabled={actionBusy}
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-950/50 hover:bg-red-950/80 border border-red-800/50 text-xs font-medium text-red-200 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Record</span>
          </button>
        </div>
      </div>

      <section className="p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-slate-400">
              <span className="capitalize">{detail.email.provider}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">
                Sent {new Date(detail.email.sent_at).toLocaleString()}
              </span>
            </div>
            <h1 className="text-xl font-semibold text-white">{detail.email.subject}</h1>
            <div className="text-sm text-slate-300">
              Recipients ({detail.recipients.length}): {detail.recipients.map((r) => r.recipient_email).join(', ')}
            </div>
          </div>
          <div className="text-right space-y-1">
            <div className="text-xs text-slate-400">Tracking Status</div>
            <EmailStatusIndicator
              status={overallStatus}
              size="lg"
              showLabel
              automatedCount={totalAutomated}
              estimatedHumanCount={totalHuman}
              clickCount={totalClicks}
              lastEventAt={primaryRecipient?.last_open_at || detail.email.sent_at}
              recipients={detail.recipients}
              emailMeta={detail.email}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 pt-4 border-t border-slate-800/80">
          <div>
            <div className="text-xs text-slate-400">First Open Signal</div>
            <div className="text-sm font-mono tabular-nums text-white mt-1">
              {primaryRecipient?.first_open_at
                ? new Date(primaryRecipient.first_open_at).toLocaleString()
                : 'None yet'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Last Open Signal</div>
            <div className="text-sm font-mono tabular-nums text-white mt-1">
              {primaryRecipient?.last_open_at
                ? new Date(primaryRecipient.last_open_at).toLocaleString()
                : 'None yet'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Raw Image Requests</div>
            <div className="text-lg font-mono tabular-nums text-white mt-0.5">{totalImageRequests}</div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Automated / Proxy</div>
            <div className="text-lg font-mono tabular-nums text-amber-300 mt-0.5">{totalAutomated}</div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Link Clicks</div>
            <div className="text-lg font-mono tabular-nums text-purple-300 mt-0.5">{totalClicks}</div>
          </div>
        </div>
      </section>

      <section className="p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Recipients Status Breakdown</h2>
            <p className="text-xs text-slate-400">
              Each recipient is tracked independently with distinct pixel, click, delivery confirmation, and bounce records.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-800/70">
          {detail.recipients.map((rec) => {
            const recStatus = deriveRecipientStatus(rec, detail.email);
            return (
              <div
                key={rec.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm font-medium text-white">{rec.recipient_email}</span>
                    <EmailStatusIndicator
                      status={recStatus}
                      size="md"
                      showLabel
                      recipientEmail={rec.recipient_email}
                      automatedCount={rec.automated_requests}
                      estimatedHumanCount={rec.estimated_human_opens}
                      clickCount={rec.click_count}
                      lastEventAt={rec.last_open_at || rec.read_receipt_confirmed_at || rec.bounced_at}
                      deliverySource={rec.delivery_source}
                      emailMeta={detail.email}
                    />
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                    <span>Human signals: {rec.estimated_human_opens}</span>
                    <span>Proxy/prefetch: {rec.automated_requests}</span>
                    <span>Clicks: {rec.click_count}</span>
                    {rec.read_receipt_confirmed_at && (
                      <span className="text-slate-300">
                        Confirmed {new Date(rec.read_receipt_confirmed_at).toLocaleString()}
                        {rec.delivery_source ? ` (${rec.delivery_source})` : ''}
                      </span>
                    )}
                    {rec.bounced_at && (
                      <span className="text-red-400">
                        Bounced {new Date(rec.bounced_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!rec.read_receipt_confirmed_at && !rec.bounced_at && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleConfirmDelivery(rec.id)}
                      className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 transition-colors"
                    >
                      Confirm Delivery
                    </button>
                  )}
                  {!rec.bounced_at && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleRecordBounce(rec.id)}
                      className="px-2.5 py-1.5 rounded-md bg-red-950/50 hover:bg-red-950/80 border border-red-800/40 text-[11px] font-medium text-red-200 transition-colors"
                    >
                      Record Bounce
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className="xl:col-span-7 p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
          <h2 className="text-base font-semibold text-white">Chronological Activity Timeline</h2>

          {detail.events.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 border-t border-slate-800/80">
              No pixel requests, link clicks, delivery confirmations, or bounces recorded for this message yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {detail.events.map((evt) => {
                const isProxy =
                  evt.event_classification === 'possible_proxy_or_prefetch' ||
                  evt.event_classification === 'security_scanner_suspected';
                const isClick = evt.event_type === 'link_click';
                const isReceipt = evt.event_type === 'read_receipt';
                const isBounce = evt.event_type === 'bounce';
                const isDeliveryConfirm =
                  isReceipt && evt.user_agent_family === 'Delivery Confirmation';

                return (
                  <div key={evt.id} className="py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 shrink-0">
                        {isBounce ? (
                          <AlertTriangle className="w-4 h-4 text-red-400" />
                        ) : isReceipt ? (
                          <CheckCircle2 className="w-4 h-4 text-slate-300" />
                        ) : isClick ? (
                          <MousePointerClick className="w-4 h-4 text-purple-400" />
                        ) : isProxy ? (
                          <Bot className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Radio className="w-4 h-4 text-emerald-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white">
                          {isBounce
                            ? 'Delivery Bounce / Failure'
                            : isDeliveryConfirm
                              ? 'Confirmed Delivery Status Notification'
                              : isReceipt
                                ? 'Confirmed Explicit Read Receipt'
                                : isClick && isProxy
                                  ? 'Suspected Security Link Scanner Request'
                                  : isClick
                                    ? 'Tracked Link Click'
                                    : isProxy
                                      ? 'Possible Proxy or Automated Prefetch'
                                      : 'Estimated Human Pixel Signal'}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          <span>{evt.recipient_email}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{evt.user_agent_family}</span>
                          {evt.proxy_provider && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className={isBounce ? 'text-red-300' : 'text-amber-300'}>
                                {evt.proxy_provider}
                              </span>
                            </>
                          )}
                        </div>
                        {evt.original_url && (
                          <div className="text-xs font-mono text-purple-300 truncate mt-1">
                            {evt.original_url}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                      {new Date(evt.event_timestamp).toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="xl:col-span-5 space-y-5">
          <section className="p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
            <h2 className="text-base font-semibold text-white">Tracked Links</h2>
            {detail.links.length === 0 ? (
              <p className="text-xs text-slate-400">No tracked links were embedded in this email.</p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {detail.links.map((lnk) => (
                  <div key={lnk.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <a
                        href={lnk.original_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-mono text-purple-300 hover:underline inline-flex items-center gap-1 max-w-full truncate"
                      >
                        <span className="truncate">{lnk.original_url}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <div className="text-[11px] text-slate-500 mt-0.5">{lnk.recipient_email}</div>
                    </div>
                    <div className="text-sm font-mono tabular-nums text-white shrink-0">
                      {lnk.click_count} clicks
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Info className="w-4 h-4 text-violet-400" />
              <span>Tracking Accuracy & Limitations</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Sending does not confirm delivery, and pixel-based open signals detect image fetches rather than guaranteed human reading. Apple Mail Privacy Protection, Gmail Image Proxy, Yahoo Mail Proxy, and corporate security scanners can prefetch images or scan links automatically. Conversely, recipients who block remote images will generate zero open signals even after reading. Only an explicit DSN or returned read receipt confirms delivery or acknowledgment.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
