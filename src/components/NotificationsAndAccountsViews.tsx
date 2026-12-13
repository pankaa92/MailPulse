import { useState, type FormEvent } from 'react';
import { Bell, Check, ExternalLink, Mail, Plus, Radio, Send, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import type {
  ConnectedAccountData,
  EmailProvider,
  NotificationItem,
  NotificationSettingsData,
} from '../types/api.ts';

export function NotificationsView({
  notifications,
  settings,
  onMarkRead,
  onMarkAllRead,
  onSaveSettings,
}: {
  notifications: NotificationItem[];
  settings: NotificationSettingsData | null;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onSaveSettings: (patch: Partial<Record<string, boolean | string>>) => Promise<void>;
}) {
  const [browserPermission, setBrowserPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  const requestDesktopAlerts = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setBrowserPermission(perm);
    if (perm === 'granted') {
      new Notification('MailPulse Alerts Enabled', {
        body: 'You will receive desktop alerts when open signals or link clicks are detected.',
      });
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <section className="xl:col-span-7 p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Engagement Alerts</h2>
            <p className="text-xs text-slate-400">Deduplicated open signal and link click alerts</p>
          </div>
          <button
            type="button"
            onClick={() => void onMarkAllRead()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Mark all read</span>
          </button>
        </div>

        {notifications.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400 border-t border-slate-800/80">
            No notifications yet. Alerts appear here when tracked recipients trigger open signals or link clicks.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {notifications.map((item) => (
              <div key={item.id} className="py-3.5 flex items-start justify-between gap-4">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-medium ${item.read_at ? 'text-slate-300' : 'text-white'}`}>
                      {item.title}
                    </span>
                    {!item.read_at && (
                      <span className="text-[11px] font-medium text-violet-400">Unread</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">{item.message}</p>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    {new Date(item.created_at).toLocaleString()}
                  </div>
                </div>
                {!item.read_at && (
                  <button
                    type="button"
                    onClick={() => void onMarkRead(item.id)}
                    className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 shrink-0"
                  >
                    Mark read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="xl:col-span-5 p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-5 h-fit">
        <div>
          <h2 className="text-base font-semibold text-white">Notification Controls</h2>
          <p className="text-xs text-slate-400">Configure Chrome & browser alert delivery</p>
        </div>

        <div className="p-3.5 rounded-lg bg-[#070B14] border border-slate-800 flex items-center justify-between gap-3">
          <div className="text-xs">
            <div className="font-medium text-slate-200">Desktop Browser Alerts</div>
            <div className="text-slate-400 mt-0.5">Permission: {browserPermission}</div>
          </div>
          <button
            type="button"
            onClick={() => void requestDesktopAlerts()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Enable</span>
          </button>
        </div>

        {settings && (
          <div className="space-y-3 text-sm">
            <label className="flex items-center justify-between py-1">
              <span className="text-slate-200">Open signal alerts</span>
              <input
                type="checkbox"
                checked={Boolean(settings.open_notifications)}
                onChange={(e) => void onSaveSettings({ open_notifications: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between py-1">
              <span className="text-slate-200">Link click alerts</span>
              <input
                type="checkbox"
                checked={Boolean(settings.click_notifications)}
                onChange={(e) => void onSaveSettings({ click_notifications: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between py-1">
              <span className="text-slate-200">Tracking issue alerts</span>
              <input
                type="checkbox"
                checked={Boolean(settings.issue_notifications)}
                onChange={(e) => void onSaveSettings({ issue_notifications: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between py-1">
              <span className="text-slate-200">Notification sound</span>
              <input
                type="checkbox"
                checked={Boolean(settings.sound_enabled)}
                onChange={(e) => void onSaveSettings({ sound_enabled: e.target.checked })}
              />
            </label>

            <div className="pt-3 border-t border-slate-800 space-y-3">
              <label className="flex items-center justify-between">
                <span className="text-slate-200">Quiet hours</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings.quiet_hours_enabled)}
                  onChange={(e) => void onSaveSettings({ quiet_hours_enabled: e.target.checked })}
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Start</label>
                  <input
                    type="time"
                    value={settings.quiet_hours_start}
                    onChange={(e) => void onSaveSettings({ quiet_hours_start: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">End</label>
                  <input
                    type="time"
                    value={settings.quiet_hours_end}
                    onChange={(e) => void onSaveSettings({ quiet_hours_end: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

interface CreatedTrackingBundle {
  email: { id: string; subject: string; provider: EmailProvider; sentAt: string };
  recipients: Array<{
    recipientEmail: string;
    pixelUrl: string;
    links: Array<{ originalUrl: string; clickUrl: string }>;
  }>;
}

export function ConnectedAccountsView({
  accounts,
  onAddAccount,
  onToggleAccount,
  onDeleteAccount,
  onEmailCreated,
  onOpenEmailDetail,
}: {
  accounts: ConnectedAccountData[];
  onAddAccount: (provider: EmailProvider, emailAddress: string, displayName: string) => Promise<void>;
  onToggleAccount: (id: string, enabled: boolean) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onEmailCreated: () => Promise<void>;
  onOpenEmailDetail: (emailId: string) => void;
}) {
  const [provider, setProvider] = useState<EmailProvider>('gmail');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountLabel, setAccountLabel] = useState('');
  const [adding, setAdding] = useState(false);

  // Live Compose & Tracking Lab state
  const [composeProvider, setComposeProvider] = useState<EmailProvider>('gmail');
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeLink, setComposeLink] = useState('https://example.com/proposal');
  const [composeTrackEnabled, setComposeTrackEnabled] = useState(true);
  const [composeBusy, setComposeBusy] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [createdBundle, setCreatedBundle] = useState<CreatedTrackingBundle | null>(null);
  const [triggerStatus, setTriggerStatus] = useState<string | null>(null);

  const handleAddAccount = async (e: FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      await onAddAccount(provider, accountEmail.trim(), accountLabel.trim());
      setAccountEmail('');
      setAccountLabel('');
    } finally {
      setAdding(false);
    }
  };

  const handleCreateTrackedCompose = async (e: FormEvent) => {
    e.preventDefault();
    setComposeError(null);
    setTriggerStatus(null);
    if (!composeTrackEnabled) {
      setComposeError('MailPulse tracking toggle is Off — no tracking pixel, links, or record created.');
      setCreatedBundle(null);
      return;
    }

    setComposeBusy(true);
    try {
      const recipients = composeTo
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const links = composeLink.trim() ? [composeLink.trim()] : [];
      const res = await apiFetch<CreatedTrackingBundle>('/api/emails', {
        method: 'POST',
        body: JSON.stringify({
          provider: composeProvider,
          subject: composeSubject.trim(),
          recipients,
          links,
          trackingEnabled: true,
        }),
      });
      setCreatedBundle(res);
      await onEmailCreated();
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : 'Failed to create tracked email.');
    } finally {
      setComposeBusy(false);
    }
  };

  const triggerRealPixelFetch = async (pixelUrl: string) => {
    const res = await fetch(pixelUrl, { cache: 'no-store' });
    if (res.ok) {
      setTriggerStatus('Real 1x1 transparent GIF pixel requested and open signal recorded.');
      await onEmailCreated();
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <div className="xl:col-span-5 space-y-5">
        <section className="p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">Connected Webmail Profiles</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Link sender addresses for Gmail, Outlook Web, and Yahoo Mail. MailPulse never asks for mailbox passwords.
            </p>
          </div>

          <form onSubmit={handleAddAccount} className="space-y-3 pt-2 border-t border-slate-800/80">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as EmailProvider)}
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white"
              >
                <option value="gmail">Gmail</option>
                <option value="outlook">Outlook Web</option>
                <option value="yahoo">Yahoo Mail</option>
              </select>
              <input
                type="text"
                value={accountLabel}
                onChange={(e) => setAccountLabel(e.target.value)}
                placeholder="Label (e.g. Work)"
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white placeholder:text-slate-500"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="email"
                required
                value={accountEmail}
                onChange={(e) => setAccountEmail(e.target.value)}
                placeholder="sender@gmail.com"
                className="flex-1 px-3 py-2 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={adding}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Connect</span>
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-800/70">
            {accounts.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">No sender addresses connected yet.</p>
            ) : (
              accounts.map((acc) => (
                <div key={acc.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{acc.email_address}</div>
                    <div className="text-xs text-slate-400 capitalize">
                      {acc.provider} · {acc.display_name}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onToggleAccount(acc.id, !acc.enabled)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
                        acc.enabled
                          ? 'bg-emerald-950/60 border-emerald-600/40 text-emerald-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {acc.enabled ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteAccount(acc.id)}
                      className="p-1.5 rounded-md hover:bg-slate-800 text-red-400"
                      title="Remove account"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="xl:col-span-7 p-5 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-semibold text-white">Compose & Tracking Integration Lab</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Generates real tracking pixels and click links for testing. MailPulse does not send SMTP mail itself—your Gmail, Outlook, or Yahoo inbox delivers the email.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#070B14] border border-slate-800">
            <Mail className="w-3.5 h-3.5 text-violet-400" />
            <span className="text-xs font-medium text-slate-200">Track Email</span>
            <button
              type="button"
              onClick={() => setComposeTrackEnabled(!composeTrackEnabled)}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                composeTrackEnabled
                  ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {composeTrackEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateTrackedCompose} className="space-y-3">
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Platform Adapter</label>
              <select
                value={composeProvider}
                onChange={(e) => setComposeProvider(e.target.value as EmailProvider)}
                className="w-full px-3 py-2 rounded-lg bg-[#070B14] border border-slate-800 text-sm text-white"
              >
                <option value="gmail">Gmail</option>
                <option value="outlook">Outlook Web</option>
                <option value="yahoo">Yahoo Mail</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Recipient Email(s)</label>
              <input
                type="text"
                required
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder="recipient@company.com"
                className="w-full px-3 py-2 rounded-lg bg-[#070B14] border border-slate-800 text-sm text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Subject</label>
              <input
                type="text"
                required
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Q4 Partnership Proposal"
                className="w-full px-3 py-2 rounded-lg bg-[#070B14] border border-slate-800 text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Link to Track (optional)</label>
              <input
                type="url"
                value={composeLink}
                onChange={(e) => setComposeLink(e.target.value)}
                placeholder="https://example.com/proposal"
                className="w-full px-3 py-2 rounded-lg bg-[#070B14] border border-slate-800 text-sm text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          {composeError && (
            <div className="p-3 rounded-lg bg-amber-950/50 border border-amber-700/40 text-xs text-amber-200">
              {composeError}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-400">
              {composeTrackEnabled
                ? 'Creates tracking pixel & link tokens so you can test locally or send via Gmail.'
                : 'Tracking Off: zero pixel or link rewriting will occur.'}
            </span>
            <button
              type="submit"
              disabled={composeBusy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{composeBusy ? 'Generating...' : 'Generate Tracking Tokens'}</span>
            </button>
          </div>
        </form>

        {createdBundle && (
          <div className="p-4 rounded-xl bg-[#070B14] border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-emerald-300">
                Tracking Tokens Ready · {createdBundle.email.subject}
              </div>
              <button
                type="button"
                onClick={() => onOpenEmailDetail(createdBundle.email.id)}
                className="text-xs text-violet-300 hover:underline"
              >
                Open Activity Detail
              </button>
            </div>

            {createdBundle.recipients.map((rec) => {
              const firstTrackedLink = rec.links[0]?.clickUrl || '';
              const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(rec.recipientEmail)}&su=${encodeURIComponent(createdBundle.email.subject)}${firstTrackedLink ? `&body=${encodeURIComponent(firstTrackedLink)}` : ''}`;

              return (
                <div key={rec.recipientEmail} className="space-y-2.5 pt-2 border-t border-slate-800/80 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-200">Recipient: {rec.recipientEmail}</span>
                    <a
                      href={gmailComposeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 font-medium"
                    >
                      <span>Compose in Gmail</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="font-mono text-[11px] text-slate-400 break-all">{rec.pixelUrl}</code>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(
                            `<img src="${rec.pixelUrl}" width="1" height="1" alt="" style="opacity:0.01" />`,
                          );
                          setTriggerStatus('Copied 1x1 pixel HTML tag to clipboard.');
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium"
                      >
                        Copy Pixel HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => void triggerRealPixelFetch(rec.pixelUrl)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium"
                      >
                        <Radio className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Trigger Real Pixel Load</span>
                      </button>
                    </div>
                  </div>

                  {rec.links.map((lnk) => (
                    <div key={lnk.clickUrl} className="flex flex-wrap items-center justify-between gap-2">
                      <code className="font-mono text-[11px] text-blue-300 break-all">{lnk.clickUrl}</code>
                      <a
                        href={lnk.clickUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => {
                          setTimeout(() => {
                            void onEmailCreated();
                          }, 600);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-200 font-medium shrink-0"
                      >
                        <span>Open Tracked Link</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                </div>
              );
            })}

            {triggerStatus && (
              <div className="text-xs text-emerald-300 pt-1">{triggerStatus}</div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
