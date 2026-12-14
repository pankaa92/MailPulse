import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bot, ExternalLink, MousePointerClick, Radio } from 'lucide-react';
import { EmailStatusIndicator } from './EmailStatusIndicator.tsx';
import type {
  DailyActivityPoint,
  ProviderMetric,
  TrackingEventRecord,
} from '../types/api.ts';

export function OpenActivityView({
  events,
  onSelectEmail,
}: {
  events: TrackingEventRecord[];
  onSelectEmail: (emailId: string) => void;
}) {
  const openEvents = events.filter(
    (e) => e.event_type === 'pixel_request' || e.event_type === 'read_receipt',
  );

  const estimatedHuman = openEvents.filter(
    (e) => e.event_classification === 'estimated_human_signal',
  ).length;
  const proxyPrefetch = openEvents.filter(
    (e) => e.event_classification === 'possible_proxy_or_prefetch',
  ).length;
  const explicitReceipts = openEvents.filter(
    (e) => e.event_type === 'read_receipt',
  ).length;

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90">
          <div className="text-xs text-slate-400">Estimated Human Signals</div>
          <div className="text-2xl font-semibold tabular-nums text-blue-400 mt-1">
            {estimatedHuman}
          </div>
          <div className="text-xs text-slate-500 mt-1">Direct image fetches without proxy markers</div>
        </div>
        <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90">
          <div className="text-xs text-slate-400">Possible Proxy / Prefetch</div>
          <div className="text-2xl font-semibold tabular-nums text-amber-400 mt-1">
            {proxyPrefetch}
          </div>
          <div className="text-xs text-slate-500 mt-1">Apple MPP, GoogleImageProxy, YahooProxy, scanners</div>
        </div>
        <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90">
          <div className="text-xs text-slate-400">Confirmed Read Receipts</div>
          <div className="text-2xl font-semibold tabular-nums text-violet-400 mt-1">
            {explicitReceipts}
          </div>
          <div className="text-xs text-slate-500 mt-1">Explicitly returned MDN receipts</div>
        </div>
      </section>

      <section className="rounded-xl bg-[#0D1322] border border-slate-800/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-white">Open Signal Stream</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Every pixel request is logged individually so automated proxies never masquerade as guaranteed reads.
          </p>
        </div>

        {openEvents.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            No pixel open signals or read receipts recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {openEvents.map((evt) => {
              const isProxy = evt.event_classification === 'possible_proxy_or_prefetch';
              return (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => onSelectEmail(evt.email_id)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-900/50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {isProxy ? (
                      <Bot className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <Radio className="w-4 h-4 text-violet-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">
                        {evt.subject || 'Tracked Email'}
                      </div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">
                        {evt.recipient_email} · {evt.user_agent_family}
                        {evt.proxy_provider ? ` · ${evt.proxy_provider}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className={`text-xs font-medium ${isProxy ? 'text-amber-300' : evt.event_type === 'read_receipt' ? 'text-slate-300' : 'text-blue-400'}`}>
                        {evt.event_type === 'read_receipt'
                          ? 'Confirmed Receipt'
                          : isProxy
                            ? 'Automated / Proxy'
                            : 'Estimated Open'}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {new Date(evt.event_timestamp).toLocaleString()}
                      </div>
                    </div>
                    <EmailStatusIndicator
                      status={evt.event_type === 'read_receipt' ? 'delivery_confirmed' : 'open_signal_detected'}
                      size="sm"
                      recipientEmail={evt.recipient_email}
                      lastEventAt={evt.event_timestamp}
                      deliverySource={evt.proxy_provider}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function LinkClicksView({
  events,
  onSelectEmail,
}: {
  events: TrackingEventRecord[];
  onSelectEmail: (emailId: string) => void;
}) {
  const clickEvents = events.filter((e) => e.event_type === 'link_click');
  const scannerClicks = clickEvents.filter(
    (e) => e.event_classification === 'security_scanner_suspected',
  ).length;

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90">
          <div className="text-xs text-slate-400">Total Click Events</div>
          <div className="text-2xl font-semibold tabular-nums text-purple-400 mt-1">
            {clickEvents.length}
          </div>
        </div>
        <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90">
          <div className="text-xs text-slate-400">Estimated Human Clicks</div>
          <div className="text-2xl font-semibold tabular-nums text-purple-300 mt-1">
            {clickEvents.length - scannerClicks}
          </div>
        </div>
        <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90">
          <div className="text-xs text-slate-400">Suspected Security Scanners</div>
          <div className="text-2xl font-semibold tabular-nums text-amber-400 mt-1">
            {scannerClicks}
          </div>
        </div>
      </section>

      <section className="rounded-xl bg-[#0D1322] border border-slate-800/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-white">Destination Link Click Log</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Validated HTTP/HTTPS redirects with automated URL-scanner classification
          </p>
        </div>

        {clickEvents.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            No tracked link clicks detected yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {clickEvents.map((evt) => {
              const isScanner = evt.event_classification === 'security_scanner_suspected';
              return (
                <div
                  key={evt.id}
                  onClick={() => onSelectEmail(evt.email_id)}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-900/50 cursor-pointer transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <MousePointerClick className="w-4 h-4 text-purple-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">
                        {evt.subject || 'Tracked Email'}
                      </div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">
                        {evt.recipient_email} · {evt.user_agent_family}
                      </div>
                      {evt.original_url && (
                        <div className="inline-flex items-center gap-1 text-xs font-mono text-purple-300 truncate mt-1">
                          <span className="truncate">{evt.original_url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className={`text-xs font-medium ${isScanner ? 'text-amber-300' : 'text-purple-300'}`}>
                        {isScanner ? 'Scanner Suspected' : 'Human Click Signal'}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {new Date(evt.event_timestamp).toLocaleString()}
                      </div>
                    </div>
                    <EmailStatusIndicator
                      status="link_clicked"
                      size="sm"
                      recipientEmail={evt.recipient_email}
                      lastEventAt={evt.event_timestamp}
                      deliverySource={evt.proxy_provider}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function AnalyticsView({
  daily,
  providers,
}: {
  daily: DailyActivityPoint[];
  providers: ProviderMetric[];
}) {
  return (
    <div className="space-y-6">
      <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Engagement vs. Automated Signal Velocity</h2>
          <p className="text-xs text-slate-400">
            Compare estimated open signals and link clicks against automated proxy/scanner fetches over time
          </p>
        </div>

        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={daily} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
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
              <Line type="monotone" dataKey="openSignals" name="Pixel Requests" stroke="#2563EB" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="linkClicks" name="Link Clicks" stroke="#A855F7" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="automatedSignals" name="Proxy / Automated" stroke="#F59E0B" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Platform Performance Breakdown</h2>
          <p className="text-xs text-slate-400">Gmail, Outlook Web, and Yahoo Mail comparison</p>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={providers} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
              <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 12 }} />
              <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0B1120',
                  borderColor: '#1E293B',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="totalEmails" name="Tracked Emails" fill="#64748B" radius={[4, 4, 0, 0]} />
              <Bar dataKey="openSignals" name="Open Signals" fill="#2563EB" radius={[4, 4, 0, 0]} />
              <Bar dataKey="linkClicks" name="Link Clicks" fill="#A855F7" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
