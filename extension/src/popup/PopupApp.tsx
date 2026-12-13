import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useExtensionStore } from '../store/extensionStore.ts';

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
        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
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

export function PopupApp() {
  const {
    apiBaseUrl,
    userEmail,
    displayName,
    connected,
    toggles,
    today,
    recentActivity,
    setToggle,
    hydrateFromStorage,
  } = useExtensionStore();

  useEffect(() => {
    void hydrateFromStorage();
  }, [hydrateFromStorage]);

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
    <div className="p-4 space-y-4 bg-[#070B14] text-slate-100">
      <header className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-violet-600 flex items-center justify-center text-white font-bold text-xs">
            M
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">MailPulse</div>
            <div className="text-[11px] text-slate-400">
              {connected ? userEmail || displayName : 'Not signed in'}
            </div>
          </div>
        </div>
        <span className={`text-[11px] font-medium ${connected ? 'text-emerald-400' : 'text-amber-400'}`}>
          {connected ? 'Connected' : 'Sign in required'}
        </span>
      </header>

      <section className="grid grid-cols-3 gap-2">
        <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
          <div className="text-[11px] text-slate-400">Tracked</div>
          <div className="text-lg font-semibold tabular-nums">{today.trackedToday}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
          <div className="text-[11px] text-slate-400">Open Signals</div>
          <div className="text-lg font-semibold tabular-nums text-violet-300">{today.opensToday}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
          <div className="text-[11px] text-slate-400">Link Clicks</div>
          <div className="text-lg font-semibold tabular-nums text-blue-300">{today.clicksToday}</div>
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
        <div className="text-xs font-medium text-slate-400">Recent Activity</div>
        {recentActivity.length === 0 ? (
          <div className="text-xs text-slate-500 p-3 rounded-lg bg-[#0D1322] border border-slate-800">
            No engagement signals recorded yet today.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-28 overflow-y-auto">
            {recentActivity.slice(0, 4).map((item) => (
              <div key={item.id} className="p-2 rounded-lg bg-[#0D1322] border border-slate-800 text-xs">
                <div className="font-medium text-slate-200 truncate">{item.subject}</div>
                <div className="text-[11px] text-slate-400 truncate">
                  {item.eventType === 'link_click' ? 'Link click' : 'Open signal'} · {item.recipientEmail}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <footer className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={openDashboard}
          className="flex-1 py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
        >
          Open Dashboard
        </button>
        <button
          type="button"
          onClick={openSettings}
          className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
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
