import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, MailPlus, Search } from 'lucide-react';
import {
  deriveEmailStatus,
  deriveRecipientStatus,
  type CanonicalEmailStatus,
} from '../../shared/emailStatus.ts';
import { EmailStatusIndicator } from './EmailStatusIndicator.tsx';
import type {
  AnalyticsOverview,
  DailyActivityPoint,
  ProviderMetric,
  TrackedEmailSummary,
  TrackingEventRecord,
} from '../types/api.ts';

interface OverviewViewProps {
  overview: AnalyticsOverview | null;
  daily: DailyActivityPoint[];
  providers: ProviderMetric[];
  emails: TrackedEmailSummary[];
  recentEvents: TrackingEventRecord[];
  days: number;
  search: string;
  providerFilter: string;
  statusFilter: string;
  loading: boolean;
  onDaysChange: (days: number) => void;
  onSearchChange: (val: string) => void;
  onProviderFilterChange: (val: string) => void;
  onStatusFilterChange: (val: string) => void;
  onSelectEmail: (emailId: string) => void;
  onOpenComposeLab: () => void;
}

const DATE_RANGES = [
  { label: '7 Days', value: 7 },
  { label: '14 Days', value: 14 },
  { label: '30 Days', value: 30 },
  { label: '90 Days', value: 90 },
];

export function OverviewView({
  overview,
  daily,
  providers,
  emails,
  recentEvents,
  days,
  search,
  providerFilter,
  statusFilter,
  loading,
  onDaysChange,
  onSearchChange,
  onProviderFilterChange,
  onStatusFilterChange,
  onSelectEmail,
  onOpenComposeLab,
}: OverviewViewProps) {
  const cards = [
    {
      label: 'Total Tracked Emails',
      value: overview?.totalTrackedEmails ?? 0,
      sub: `${overview?.today.tracked_today ?? 0} sent today`,
      accent: 'text-white',
    },
    {
      label: 'Emails with Open Signals',
      value: overview?.emailsWithOpenSignals ?? 0,
      sub: `${overview?.today.opens_today ?? 0} pixel events today`,
      accent: 'text-emerald-400',
    },
    {
      label: 'Emails with Click Activity',
      value: overview?.emailsWithClickActivity ?? 0,
      sub: `${overview?.today.clicks_today ?? 0} link clicks today`,
      accent: 'text-blue-400',
    },
    {
      label: 'No Open Signal Detected',
      value: overview?.noOpenSignalDetected ?? 0,
      sub: 'Images blocked or unread',
      accent: 'text-slate-300',
    },
    {
      label: 'Open Signal Rate',
      value: `${(overview?.openSignalRate ?? 0).toFixed(1)}%`,
      sub: 'Estimated pixel signal ratio',
      accent: 'text-violet-400',
    },
    {
      label: 'Click Event Rate',
      value: `${(overview?.clickEventRate ?? 0).toFixed(1)}%`,
      sub: 'Tracked link engagement',
      accent: 'text-sky-400',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search subject or recipient..."
              className="pl-9 pr-3 py-2 w-64 rounded-lg bg-[#0D1322] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
            />
          </div>

          <select
            value={providerFilter}
            onChange={(e) => onProviderFilterChange(e.target.value)}
            aria-label="Filter by provider"
            className="px-3 py-2 rounded-lg bg-[#0D1322] border border-slate-800 text-sm text-slate-200 focus:outline-none focus:border-violet-500"
          >
            <option value="all">All Providers</option>
            <option value="gmail">Gmail</option>
            <option value="outlook">Outlook Web</option>
            <option value="yahoo">Yahoo Mail</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            aria-label="Filter by status"
            className="px-3 py-2 rounded-lg bg-[#0D1322] border border-slate-800 text-sm text-slate-200 focus:outline-none focus:border-violet-500"
          >
            <option value="all">All Statuses</option>
            <option value="Sent">Sent</option>
            <option value="Delivery Confirmed">Delivery Confirmed</option>
            <option value="Open Signal Detected">Open Signal Detected</option>
            <option value="Link Clicked">Link Clicked</option>
            <option value="No Open Signal">No Open Signal</option>
            <option value="Tracking Unavailable">Tracking Unavailable</option>
            <option value="Bounced">Bounced</option>
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1322] border border-slate-800">
          {DATE_RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              onClick={() => onDaysChange(r.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                days === r.value
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 flex flex-col justify-between gap-3"
          >
            <div className="text-xs font-medium text-slate-400">{card.label}</div>
            {loading ? (
              <div className="h-8 w-24 rounded bg-slate-800 animate-pulse" />
            ) : (
              <div className={`text-3xl font-semibold tracking-tight tabular-nums ${card.accent}`}>
                {card.value}
              </div>
            )}
            <div className="text-xs text-slate-500 tabular-nums">{card.sub}</div>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Daily Tracking Activity</h2>
              <p className="text-xs text-slate-400">
                Tracked sends, pixel open signals, link clicks, and automated proxy fetches
              </p>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={daily} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="mpOpenGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="mpClickGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  dataKey="date"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  tickFormatter={(v: string) => v.slice(5)}
                />
                <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1120',
                    borderColor: '#1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="openSignals"
                  name="Open Signals"
                  stroke="#8B5CF6"
                  strokeWidth={2}
                  fill="url(#mpOpenGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="linkClicks"
                  name="Link Clicks"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  fill="url(#mpClickGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="trackedEmails"
                  name="Tracked Sent"
                  stroke="#10B981"
                  strokeWidth={1.5}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-4 p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">Provider Distribution</h2>
            <p className="text-xs text-slate-400">Tracked emails and engagement by webmail host</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={providers} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1120',
                    borderColor: '#1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="totalEmails" name="Tracked Emails" fill="#6366F1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="openSignals" name="Open Signals" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="linkClicks" name="Link Clicks" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Recent Email Activity</h2>
            <button
              type="button"
              onClick={onOpenComposeLab}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-violet-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <MailPlus className="w-3.5 h-3.5" />
              <span>Compose Tracked Email</span>
            </button>
          </div>

          {emails.length === 0 ? (
            <div className="py-10 text-center space-y-3 border-t border-slate-800/70">
              <p className="text-sm text-slate-300 font-medium">No tracked emails recorded yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Enable MailPulse in a Gmail, Outlook, or Yahoo compose window—or send a test email from the Compose Simulator—to start tracking real engagement.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {emails.slice(0, 6).map((item) => {
                const canonicalStatus = deriveEmailStatus(item);
                const recipients = item.recipients || [];
                return (
                  <div
                    key={item.id}
                    onClick={() => onSelectEmail(item.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectEmail(item.id);
                      }
                    }}
                    className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-900/50 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{item.subject}</div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">
                        <span>{item.recipients_csv || 'No recipient'}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="capitalize">{item.provider}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          {new Date(item.sent_at).toLocaleString()}
                        </span>
                      </div>
                      {recipients.length > 1 && (
                        <div className="flex flex-wrap items-center gap-2.5 mt-1.5" onClick={(e) => e.stopPropagation()}>
                          {recipients.slice(0, 4).map((rec) => (
                            <span
                              key={rec.id}
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400"
                            >
                              <EmailStatusIndicator
                                status={deriveRecipientStatus(rec, {
                                  tracking_enabled: item.tracking_enabled,
                                  revoked_at: item.revoked_at,
                                  status: item.status,
                                })}
                                size="sm"
                                recipientEmail={rec.recipient_email}
                                automatedCount={rec.automated_requests}
                                estimatedHumanCount={rec.estimated_human_opens}
                                clickCount={rec.click_count}
                                lastEventAt={rec.last_open_at || rec.read_receipt_confirmed_at || rec.bounced_at}
                                deliverySource={rec.delivery_source}
                              />
                              <span className="truncate max-w-[120px]">{rec.recipient_email.split('@')[0]}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <EmailStatusIndicator
                        status={canonicalStatus}
                        size="md"
                        showLabel
                        automatedCount={item.automated_requests}
                        estimatedHumanCount={item.estimated_human_opens}
                        clickCount={item.click_events}
                        lastEventAt={item.last_open_at || item.sent_at}
                        deliverySource={item.delivery_source}
                        recipients={recipients}
                        emailMeta={{
                          tracking_enabled: item.tracking_enabled,
                          revoked_at: item.revoked_at,
                          status: item.status,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => onSelectEmail(item.id)}
                        aria-label={`Open details for ${item.subject}`}
                        className="text-slate-500 hover:text-slate-300"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="xl:col-span-5 p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">Recent Recipient Activity</h2>
            <p className="text-xs text-slate-400">Latest pixel signals, delivery receipts, and link clicks</p>
          </div>

          {recentEvents.length === 0 ? (
            <div className="py-10 text-center border-t border-slate-800/70">
              <p className="text-sm text-slate-400">No recipient events detected yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {recentEvents.slice(0, 6).map((evt) => {
                const evtStatus: CanonicalEmailStatus =
                  evt.event_type === 'link_click'
                    ? 'link_clicked'
                    : evt.event_type === 'read_receipt'
                      ? 'delivery_confirmed'
                      : evt.event_type === 'bounce'
                        ? 'bounced'
                        : evt.event_type === 'tracking_issue'
                          ? 'tracking_unavailable'
                          : 'open_signal_detected';

                return (
                  <div key={evt.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-1 shrink-0">
                        <EmailStatusIndicator
                          status={evtStatus}
                          size="sm"
                          recipientEmail={evt.recipient_email}
                          lastEventAt={evt.event_timestamp}
                          deliverySource={evt.proxy_provider}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-200 truncate">
                          {evt.recipient_email}
                        </div>
                        <div className="text-xs text-slate-400 truncate mt-0.5">
                          {evt.event_type === 'link_click'
                            ? evt.event_classification === 'security_scanner_suspected'
                              ? `Security scanner click check (${evt.proxy_provider || 'Automated'})`
                              : 'Tracked link click'
                            : evt.event_type === 'bounce'
                              ? `Bounced (${evt.proxy_provider || 'Delivery failure'})`
                              : evt.event_classification === 'possible_proxy_or_prefetch'
                                ? `Possible proxy/prefetch (${evt.proxy_provider || 'Automated'})`
                                : evt.event_type === 'read_receipt'
                                  ? `Confirmed receipt (${evt.proxy_provider || 'Explicit'})`
                                  : 'Pixel open signal'}
                          {' · '}
                          {evt.subject || 'Email'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                      {new Date(evt.event_timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
