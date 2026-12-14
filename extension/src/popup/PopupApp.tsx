import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { deriveEmailStatus, deriveRecipientStatus, type CanonicalEmailStatus } from '../../../shared/emailStatus.ts';
import { EmailStatusIndicator } from '../../../src/components/EmailStatusIndicator.tsx';
import { useExtensionStore } from '../store/extensionStore.ts';
import './popup.css';

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-slate-800/80 last:border-b-0">
      <span className="text-xs font-medium text-slate-200">{label}</span>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
          checked
            ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
            : 'bg-slate-900 border-slate-700 text-slate-400'
        }`}
      >
        {checked ? 'Enabled' : 'Paused'}
      </button>
    </div>
  );
}

function mapEventToStatus(eventType: string): CanonicalEmailStatus {
  if (eventType === 'link_click') return 'link_clicked';
  if (eventType === 'read_receipt') return 'delivery_confirmed';
  if (eventType === 'bounce') return 'bounced';
  if (eventType === 'tracking_issue') return 'tracking_unavailable';
  return 'open_signal_detected';
}

export function PopupApp() {
  const {
    apiBaseUrl,
    userEmail,
    displayName,
    connected,
    syncing,
    toggles,
    today,
    recentEmails,
    recentActivity,
    setToggle,
    hydrateFromStorage,
    refreshNow,
  } = useExtensionStore();

  useEffect(() => {
    void hydrateFromStorage();
    void refreshNow();

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const listener = (
        changes: Record<string, chrome.storage.StorageChange>,
        areaName: string,
      ) => {
        if (areaName === 'local' && (changes.mailpulse_recent_emails || changes.mailpulse_recent || changes.mailpulse_today || changes.mailpulse_auth)) {
          void hydrateFromStorage();
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
    return undefined;
  }, [hydrateFromStorage, refreshNow]);

  const openDashboard = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.create({ url: apiBaseUrl });
    }
  };

  const openSettings = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    }
  };

  return (
    <div className="p-4 space-y-3.5 bg-[#070B14] text-slate-100 w-[360px]">
      <header className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-violet-600 flex items-center justify-center text-white font-bold text-xs shrink-0">
            M
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight">MailPulse</div>
            <div className="text-[11px] text-slate-400 truncate">
              {connected ? userEmail || displayName : 'Not signed in'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {connected && (
            <button
              type="button"
              onClick={() => void refreshNow()}
              disabled={syncing}
              className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-medium text-slate-300 cursor-pointer"
            >
              {syncing ? 'Syncing...' : 'Sync'}
            </button>
          )}
          <span className={`text-[11px] font-medium ${connected ? 'text-emerald-400' : 'text-amber-400'}`}>
            {connected ? 'Connected' : 'Sign in'}
          </span>
        </div>
      </header>

      <section className="grid grid-cols-3 gap-2">
        <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
          <div className="text-[11px] text-slate-400">Tracked</div>
          <div className="text-lg font-semibold tabular-nums">{today.trackedToday}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
          <div className="text-[11px] text-slate-400">Open Signals</div>
          <div className="text-lg font-semibold tabular-nums text-emerald-400">{today.opensToday}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
          <div className="text-[11px] text-slate-400">Link Clicks</div>
          <div className="text-lg font-semibold tabular-nums text-purple-400">{today.clicksToday}</div>
        </div>
      </section>

      <section className="p-3 rounded-lg bg-[#0D1322] border border-slate-800">
        <ToggleRow
          label="Global Tracking"
          checked={toggles.globalTrackingEnabled}
          onChange={(v) => setToggle('globalTrackingEnabled', v)}
        />
        <ToggleRow
          label="Gmail"
          checked={toggles.gmailEnabled}
          onChange={(v) => setToggle('gmailEnabled', v)}
        />
        <ToggleRow
          label="Outlook Web"
          checked={toggles.outlookEnabled}
          onChange={(v) => setToggle('outlookEnabled', v)}
        />
        <ToggleRow
          label="Yahoo Mail"
          checked={toggles.yahooEnabled}
          onChange={(v) => setToggle('yahooEnabled', v)}
        />
      </section>

      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400">Tracked Emails</span>
          <span className="text-[10px] text-slate-500">Hover icons for details</span>
        </div>
        {recentEmails.length === 0 ? (
          <div className="text-xs text-slate-500 p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
            No tracked emails synced yet.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
            {recentEmails.slice(0, 6).map((email) => {
              const overallStatus = deriveEmailStatus(email);
              const recipients = email.recipients || [];
              return (
                <div key={email.id} className="p-2 rounded-lg bg-[#0D1322] border border-slate-800 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-medium text-slate-200 truncate">{email.subject}</div>
                    <EmailStatusIndicator
                      status={overallStatus}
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
                  {recipients.length > 1 ? (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {recipients.slice(0, 3).map((rec) => {
                        const rStatus = deriveRecipientStatus(rec, {
                          tracking_enabled: email.tracking_enabled,
                          revoked_at: email.revoked_at,
                          status: email.status,
                        });
                        return (
                          <span
                            key={rec.id}
                            className="inline-flex items-center gap-1 text-[10px] text-slate-400 max-w-[140px]"
                          >
                            <EmailStatusIndicator
                              status={rStatus}
                              size="sm"
                              recipientEmail={rec.recipient_email}
                              automatedCount={rec.automated_requests}
                              estimatedHumanCount={rec.estimated_human_opens}
                              clickCount={rec.click_count}
                              lastEventAt={rec.last_open_at || rec.read_receipt_confirmed_at || rec.bounced_at}
                              deliverySource={rec.delivery_source}
                              tooltipSide="top"
                            />
                            <span className="truncate">{rec.recipient_email.split('@')[0]}</span>
                          </span>
                        );
                      })}
                      {recipients.length > 3 && (
                        <span className="text-[10px] text-slate-500">+{recipients.length - 3}</span>
                      )}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 truncate">
                      {email.recipients_csv || 'Recipient'} ·{' '}
                      <span className="capitalize">{email.provider}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-1.5">
        <div className="text-xs font-medium text-slate-400">Recent Activity</div>
        {recentActivity.length === 0 ? (
          <div className="text-xs text-slate-500 p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
            No engagement signals recorded yet.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-28 overflow-y-auto pr-0.5">
            {recentActivity.slice(0, 4).map((item) => {
              const evtStatus = mapEventToStatus(item.eventType);
              return (
                <div key={item.id} className="p-2 rounded-lg bg-[#0D1322] border border-slate-800 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200 truncate">{item.subject}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {item.recipientEmail} ·{' '}
                      {item.classification === 'possible_proxy_or_prefetch'
                        ? 'Proxy/prefetch'
                        : item.classification === 'security_scanner_suspected'
                          ? 'Scanner check'
                          : item.eventType === 'link_click'
                            ? 'Click signal'
                            : item.eventType === 'read_receipt'
                              ? 'Confirmed receipt'
                              : item.eventType === 'bounce'
                                ? 'Bounced'
                                : 'Pixel signal'}
                    </div>
                  </div>
                  <EmailStatusIndicator
                    status={evtStatus}
                    size="sm"
                    recipientEmail={item.recipientEmail}
                    lastEventAt={item.timestamp}
                    tooltipSide="top"
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      <footer className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={openDashboard}
          className="flex-1 py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          Open Dashboard
        </button>
        <button
          type="button"
          onClick={openSettings}
          className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
        >
          Settings
        </button>
      </footer>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<PopupApp />);
}
