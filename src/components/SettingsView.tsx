import { useState } from 'react';
import { Check, Chrome, Copy, Download, ShieldAlert, Trash2 } from 'lucide-react';
import { auth, firebaseApiKey } from '../lib/firebase.ts';
import { apiUrl, getApiBaseUrl } from '../lib/apiClient.ts';
import type { UserPreferencesData, UserProfileData } from '../types/api.ts';

const PLANS = [
  {
    id: 'starter' as const,
    name: 'Starter',
    audience: 'For individual senders',
    price: '$0 / mo',
    limits: 'Up to 100 tracked emails/mo · Gmail support · 30-day retention',
  },
  {
    id: 'pro' as const,
    name: 'Pro',
    audience: 'For consultants & founders',
    price: '$14 / mo',
    limits: 'Unlimited tracked emails · Gmail, Outlook & Yahoo · 180-day retention',
  },
  {
    id: 'team' as const,
    name: 'Team',
    audience: 'For scaling revenue operations',
    price: '$39 / mo',
    limits: 'Shared analytics · Priority Cloudflare edge routing · 365-day retention',
  },
];

export function SettingsView({
  profile,
  preferences,
  onSavePreferences,
  onDeleteAccount,
}: {
  profile: UserProfileData | null;
  preferences: UserPreferencesData | null;
  onSavePreferences: (patch: Record<string, unknown>) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [extNotice, setExtNotice] = useState<string | null>(null);
  const [downloadingExt, setDownloadingExt] = useState(false);

  const handleDownloadExtension = async () => {
    if (!auth.currentUser) return;
    setDownloadingExt(true);
    setExtNotice(null);
    try {
      const token = await auth.currentUser.getIdToken();
      const tryFetchZip = async (endpoint: string, headers?: Record<string, string>): Promise<Blob | null> => {
        const res = await fetch(endpoint, { headers });
        if (!res.ok) return null;
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html')) return null;
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const isZipMagic =
          bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
        if (!isZipMagic) return null;
        return new Blob([buf], { type: 'application/zip' });
      };

      const blob =
        (await tryFetchZip(apiUrl('/api/extension/download'), { Authorization: `Bearer ${token}` })) ||
        (await tryFetchZip('/mailpulse-chrome-extension.zip'));

      if (!blob) {
        throw new Error(
          'Extension zip is not available on this host yet. Open your Cloudflare Worker URL or redeploy after running the build.',
        );
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mailpulse-chrome-extension.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExtNotice('Downloaded mailpulse-chrome-extension.zip. Unzip it, then load it in chrome://extensions.');
    } catch (err) {
      setExtNotice(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingExt(false);
    }
  };

  const handleCopyConnectionCode = async () => {
    if (!auth.currentUser) return;
    const token = await auth.currentUser.getIdToken();
    const payload = JSON.stringify({
      apiBaseUrl: getApiBaseUrl(),
      uid: auth.currentUser.uid,
      email: auth.currentUser.email,
      displayName: auth.currentUser.displayName || auth.currentUser.email,
      idToken: token,
      refreshToken: auth.currentUser.refreshToken,
      apiKey: firebaseApiKey,
    });
    await navigator.clipboard.writeText(payload);
    setExtNotice('Connection code copied. Paste it inside the MailPulse extension Settings page.');
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await onDeleteAccount();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <section className="p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Tracking Preferences</h2>
          <p className="text-xs text-slate-400">
            Control which email platforms can display the MailPulse compose toggle and how long events are retained.
          </p>
        </div>

        {preferences && (
          <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800/80 text-sm">
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#070B14] border border-slate-800">
              <span>Global tracking enabled</span>
              <input
                type="checkbox"
                checked={Boolean(preferences.global_tracking_enabled)}
                onChange={(e) => void onSavePreferences({ global_tracking_enabled: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#070B14] border border-slate-800">
              <span>Default compose tracking on</span>
              <input
                type="checkbox"
                checked={Boolean(preferences.default_compose_tracking)}
                onChange={(e) => void onSavePreferences({ default_compose_tracking: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#070B14] border border-slate-800">
              <span>Gmail integration</span>
              <input
                type="checkbox"
                checked={Boolean(preferences.gmail_enabled)}
                onChange={(e) => void onSavePreferences({ gmail_enabled: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#070B14] border border-slate-800">
              <span>Outlook Web integration</span>
              <input
                type="checkbox"
                checked={Boolean(preferences.outlook_enabled)}
                onChange={(e) => void onSavePreferences({ outlook_enabled: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#070B14] border border-slate-800">
              <span>Yahoo Mail integration</span>
              <input
                type="checkbox"
                checked={Boolean(preferences.yahoo_enabled)}
                onChange={(e) => void onSavePreferences({ yahoo_enabled: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#070B14] border border-slate-800">
              <span>Track links when email tracking is enabled</span>
              <input
                type="checkbox"
                checked={Boolean(preferences.track_links_by_default)}
                onChange={(e) => void onSavePreferences({ track_links_by_default: e.target.checked })}
              />
            </label>

            <div className="sm:col-span-2 flex items-center justify-between p-3 rounded-lg bg-[#070B14] border border-slate-800">
              <div>
                <div className="font-medium text-slate-200">Data Retention Window</div>
                <div className="text-xs text-slate-400">Automatically expire historical tracking telemetry</div>
              </div>
              <select
                value={preferences.retention_days}
                onChange={(e) => void onSavePreferences({ retention_days: Number(e.target.value) })}
                className="px-3 py-1.5 rounded-lg bg-[#0D1322] border border-slate-700 text-xs text-white"
              >
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
                <option value={180}>180 days</option>
                <option value={365}>365 days</option>
              </select>
            </div>
          </div>
        )}
      </section>

      <section className="p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Subscription Plans</h2>
          <p className="text-xs text-slate-400">Select the plan tier for your workspace</p>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          {PLANS.map((plan) => {
            const active = profile?.plan === plan.id;
            return (
              <div
                key={plan.id}
                className={`p-4 rounded-xl border flex flex-col justify-between gap-4 ${
                  active
                    ? 'bg-violet-950/20 border-violet-500/60'
                    : 'bg-[#070B14] border-slate-800'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-400">{plan.audience}</div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-base font-semibold text-white">{plan.name}</span>
                    <span className="text-sm font-mono tabular-nums text-violet-300">{plan.price}</span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed pt-1">{plan.limits}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void onSavePreferences({ plan: plan.id })}
                  className={`w-full py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-violet-600 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5" />}
                  <span>{active ? 'Current Plan' : `Switch to ${plan.name}`}</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Chrome className="w-4 h-4 text-blue-400" />
            <span>Chrome Extension: MailPulse — Smart Email Tracking</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingExt}
              onClick={() => void handleDownloadExtension()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingExt ? 'Preparing Zip...' : 'Download Extension (.zip)'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyConnectionCode()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Extension Connection Code</span>
            </button>
          </div>
        </div>

        <ol className="list-decimal list-inside text-xs text-slate-300 space-y-1.5 leading-relaxed">
          <li>Click <strong>Download Extension (.zip)</strong> above and unzip the folder on your computer.</li>
          <li>Open <code className="font-mono text-violet-300">chrome://extensions</code> in Google Chrome, enable <strong>Developer mode</strong> (top right), and click <strong>Load unpacked</strong> selecting the unzipped folder.</li>
          <li>Click the MailPulse extension icon, open <strong>Settings</strong>, paste your <strong>Connection Code</strong>, and grant access to Gmail, Outlook Web, or Yahoo Mail.</li>
        </ol>

        {typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-') && (
          <div className="p-3 rounded-lg bg-amber-950/50 border border-amber-700/40 text-xs text-amber-200 leading-relaxed">
            <strong>Important for live inbox tracking:</strong> You are currently viewing the private AI Studio development URL (<code className="font-mono">{window.location.hostname}</code>), which requires your Google session cookie. External email servers like Gmail Image Proxy cannot reach <code className="font-mono">/api/track/:token</code> on a private dev URL. To track real emails across external inboxes, <strong>Publish</strong> this app in AI Studio (or deploy the Cloudflare Worker in <code className="font-mono">workers/</code>) and update the Backend API Endpoint in Extension Settings.
          </div>
        )}

        {extNotice && (
          <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-700/40 text-xs text-emerald-200">
            {extNotice}
          </div>
        )}
      </section>

      <section className="p-6 rounded-xl bg-[#0D1322] border border-slate-800/90 space-y-2.5 text-xs text-slate-400 leading-relaxed">
        <h2 className="text-sm font-semibold text-white">Privacy Policy & Tracking Disclosures</h2>
        <p>
          MailPulse processes only the metadata required for emails where you explicitly enable tracking (subject line, recipient address, send timestamp, and generated token hashes). MailPulse never reads unrelated inbox threads, never stores email bodies or attachments, never collects mailbox passwords, and never retains raw recipient IP addresses.
        </p>
        <p>
          Open signal pixels are subject to recipient image blocking, Apple Mail Privacy Protection, Gmail Image Proxy, Yahoo Mail Proxy, and corporate security link scanners. MailPulse classifies suspected automated activity separately from estimated human signals and never presents unverified pixel requests as confirmed reading.
        </p>
      </section>

      <section className="p-6 rounded-xl bg-[#0D1322] border border-red-900/40 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-red-300">
          <ShieldAlert className="w-4 h-4" />
          <span>Delete Account & Tracking History</span>
        </div>
        <p className="text-xs text-slate-400">
          Permanently erase your tracked emails, recipient events, link mappings, connected accounts, and Firebase profile.
        </p>
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-950/60 hover:bg-red-950 border border-red-800/60 text-xs font-semibold text-red-200"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Account</span>
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
            >
              {deleting ? 'Deleting...' : 'Confirm Permanent Deletion'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
