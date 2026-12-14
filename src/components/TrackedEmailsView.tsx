import { Eye, MailPlus, Search, ShieldOff, Trash2 } from 'lucide-react';
import { deriveEmailStatus, deriveRecipientStatus } from '../../shared/emailStatus.ts';
import { EmailStatusIndicator } from './EmailStatusIndicator.tsx';
import type { TrackedEmailSummary } from '../types/api.ts';

interface TrackedEmailsViewProps {
  emails: TrackedEmailSummary[];
  loading: boolean;
  search: string;
  providerFilter: string;
  statusFilter: string;
  onSearchChange: (val: string) => void;
  onProviderFilterChange: (val: string) => void;
  onStatusFilterChange: (val: string) => void;
  onSelectEmail: (emailId: string) => void;
  onRevokeEmail: (emailId: string) => Promise<void>;
  onDeleteEmail: (emailId: string) => Promise<void>;
  onOpenComposeLab: () => void;
}

export function TrackedEmailsView({
  emails,
  loading,
  search,
  providerFilter,
  statusFilter,
  onSearchChange,
  onProviderFilterChange,
  onStatusFilterChange,
  onSelectEmail,
  onRevokeEmail,
  onDeleteEmail,
  onOpenComposeLab,
}: TrackedEmailsViewProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter by subject or recipient..."
              className="pl-9 pr-3 py-2 w-64 rounded-lg bg-[#0D1322] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
            />
          </div>

          <select
            value={providerFilter}
            onChange={(e) => onProviderFilterChange(e.target.value)}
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

        <button
          type="button"
          onClick={onOpenComposeLab}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <MailPlus className="w-4 h-4" />
          <span>New Tracked Compose</span>
        </button>
      </div>

      <div className="rounded-xl bg-[#0D1322] border border-slate-800/90 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                <th className="py-3 px-4">Email Subject</th>
                <th className="py-3 px-4">Recipients</th>
                <th className="py-3 px-4">Provider</th>
                <th className="py-3 px-4">Sent Date</th>
                <th className="py-3 px-4">Tracking Status</th>
                <th className="py-3 px-4">First Open Signal</th>
                <th className="py-3 px-4">Last Open Signal</th>
                <th className="py-3 px-4 text-right">Click Events</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    Loading tracked emails...
                  </td>
                </tr>
              ) : emails.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center space-y-2">
                    <div className="text-slate-300 font-medium">No matching tracked emails</div>
                    <div className="text-xs text-slate-500">
                      Compose an email with MailPulse enabled to see real open signal and click tracking records here.
                    </div>
                  </td>
                </tr>
              ) : (
                emails.map((row) => {
                  const canonicalStatus = deriveEmailStatus(row);
                  const recipients = row.recipients || [];
                  return (
                    <tr
                      key={row.id}
                      onClick={() => onSelectEmail(row.id)}
                      className="hover:bg-slate-900/60 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-white max-w-[240px] truncate">
                        {row.subject}
                      </td>
                      <td className="py-3 px-4 text-slate-300 max-w-[240px]" onClick={(e) => e.stopPropagation()}>
                        {recipients.length > 1 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {recipients.slice(0, 3).map((rec) => (
                              <span
                                key={rec.id}
                                className="inline-flex items-center gap-1 text-xs text-slate-300"
                              >
                                <EmailStatusIndicator
                                  status={deriveRecipientStatus(rec, {
                                    tracking_enabled: row.tracking_enabled,
                                    revoked_at: row.revoked_at,
                                    status: row.status,
                                  })}
                                  size="sm"
                                  recipientEmail={rec.recipient_email}
                                  automatedCount={rec.automated_requests}
                                  estimatedHumanCount={rec.estimated_human_opens}
                                  clickCount={rec.click_count}
                                  lastEventAt={rec.last_open_at || rec.read_receipt_confirmed_at || rec.bounced_at}
                                  deliverySource={rec.delivery_source}
                                />
                                <span className="truncate max-w-[110px]">{rec.recipient_email}</span>
                              </span>
                            ))}
                            {recipients.length > 3 && (
                              <span className="text-xs text-slate-500">+{recipients.length - 3}</span>
                            )}
                          </div>
                        ) : (
                          <div className="truncate">{row.recipients_csv || '—'}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-300 capitalize whitespace-nowrap">
                        {row.provider === 'outlook' ? 'Outlook Web' : row.provider === 'yahoo' ? 'Yahoo Mail' : 'Gmail'}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {new Date(row.sent_at).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <EmailStatusIndicator
                          status={canonicalStatus}
                          size="md"
                          showLabel
                          automatedCount={row.automated_requests}
                          estimatedHumanCount={row.estimated_human_opens}
                          clickCount={row.click_events}
                          lastEventAt={row.last_open_at || row.sent_at}
                          deliverySource={row.delivery_source}
                          recipients={recipients}
                          emailMeta={{
                            tracking_enabled: row.tracking_enabled,
                            revoked_at: row.revoked_at,
                            status: row.status,
                          }}
                        />
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {row.first_open_at ? new Date(row.first_open_at).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {row.last_open_at ? new Date(row.last_open_at).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                        {row.click_events}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectEmail(row.id)}
                            title="View Activity Detail"
                            className="p-1.5 rounded-md hover:bg-slate-800 text-slate-300 transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {!row.revoked_at && (
                            <button
                              type="button"
                              onClick={() => void onRevokeEmail(row.id)}
                              title="Revoke Tracking"
                              className="p-1.5 rounded-md hover:bg-slate-800 text-amber-400 transition-colors"
                            >
                              <ShieldOff className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeleteEmail(row.id)}
                            title="Delete Record"
                            className="p-1.5 rounded-md hover:bg-slate-800 text-red-400 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
