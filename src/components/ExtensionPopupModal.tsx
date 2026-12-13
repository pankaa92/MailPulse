import { X } from 'lucide-react';
import type {
  AnalyticsOverview,
  TrackingEventRecord,
  UserPreferencesData,
} from '../types/api.ts';

export function ExtensionPopupModal({
  open,
  userEmail,
  overview,
  preferences,
  recentEvents,
  onTogglePreference,
  onNavigate,
  onClose,
}: {
  open: boolean;
  userEmail: string;
  overview: AnalyticsOverview | null;
  preferences: UserPreferencesData | null;
  recentEvents: TrackingEventRecord[];
  onTogglePreference: (key: string, value: boolean) => Promise<void>;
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
        className="w-full max-w-[360px] rounded-2xl bg-[#070B14] border border-slate-700/80 shadow-2xl p-4 space-y-4 mt-10"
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
            <div className="text-lg font-semibold tabular-nums text-violet-300">
              {overview?.today.opens_today ?? 0}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#0D1322] border border-slate-800">
            <div className="text-[11px] text-slate-400">Clicks</div>
            <div className="text-lg font-semibold tabular-nums text-blue-300">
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
          <div className="text-xs font-medium text-slate-400">Recent Activity</div>
          {recentEvents.length === 0 ? (
            <div className="p-3 rounded-lg bg-[#0D1322] border border-slate-800 text-xs text-slate-500">
              No engagement signals detected yet today.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {recentEvents.slice(0, 3).map((evt) => (
                <div key={evt.id} className="p-2 rounded-lg bg-[#0D1322] border border-slate-800 text-xs">
                  <div className="font-medium text-slate-200 truncate">{evt.subject || 'Email'}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {evt.event_type === 'link_click' ? 'Link click' : 'Open signal'} · {evt.recipient_email}
                  </div>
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
