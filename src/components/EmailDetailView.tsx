import { useCallback, useEffect, useState } from 'react';
import {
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

  const handleRecordReadReceipt = async () => {
    setActionBusy(true);
    try {
      await apiFetch(`/api/emails/${emailId}/read-receipt`, { method: 'POST' });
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
  const totalClicks = detail.recipients.reduce((acc, r) => acc + r.click_count, 0);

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
            onClick={handleRecordReadReceipt}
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
              Recipient: {detail.recipients.map((r) => r.recipient_email).join(', ')}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-400">Tracking Status</div>
            <div className="text-sm font-semibold text-violet-300 mt-0.5">
              {detail.email.revoked_at ? 'Revoked' : detail.email.status}
            </div>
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
            <div className="text-lg font-mono tabular-nums text-blue-300 mt-0.5">{totalClicks}</div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className="xl:col-span-7 p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
          <h2 className="text-base font-semibold text-white">Chronological Activity Timeline</h2>

          {detail.events.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 border-t border-slate-800/80">
              No pixel requests, link clicks, or read receipts recorded for this message yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {detail.events.map((evt) => {
                const isProxy =
                  evt.event_classification === 'possible_proxy_or_prefetch' ||
                  evt.event_classification === 'security_scanner_suspected';
                const isClick = evt.event_type === 'link_click';
                const isReceipt = evt.event_type === 'read_receipt';

                return (
                  <div key={evt.id} className="py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 shrink-0">
                        {isReceipt ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : isClick ? (
                          <MousePointerClick className="w-4 h-4 text-blue-400" />
                        ) : isProxy ? (
                          <Bot className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Radio className="w-4 h-4 text-violet-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white">
                          {isReceipt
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
                              <span className="text-amber-300">{evt.proxy_provider}</span>
                            </>
                          )}
                        </div>
                        {evt.original_url && (
                          <div className="text-xs font-mono text-blue-300 truncate mt-1">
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
                        className="text-xs font-mono text-blue-300 hover:underline inline-flex items-center gap-1 max-w-full truncate"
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
              Pixel-based open signals detect image fetches rather than guaranteed human reading. Apple Mail Privacy Protection, Gmail Image Proxy, Yahoo Mail Proxy, and corporate security scanners can prefetch images or scan links automatically. Conversely, recipients who block remote images will generate zero open signals even after reading. Only an explicit returned read receipt confirms recipient acknowledgment.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
